const express = require('express');
const db = require('../db');
const cfg = require('../lib/config');
const {
  newJamedisId, newClaimCode, sha256, normalizeCode, maskEmail, maskPhone,
} = require('../lib/security');
const { verifyPatientTotp, totpFailureResponse } = require('../lib/patient2fa');
const { searchLimiter, checkInLimiter } = require('../lib/limits');
const { requireStaff, requireRole, requireCapability, requireAccess } = require('../middleware/auth');

const router = express.Router();
router.use(requireStaff);

// Roles that may look up, verify and register patients. Pure administrators are not clinical.
const CHECKIN_ROLES = ['doctor', 'nurse', 'staff', 'pharmacist'];
const CLINICAL_ROLES = ['doctor', 'nurse', 'staff'];
const ID_TYPES = ['national_id', 'passport', 'drivers_licence', 'voters_id', 'other'];

const ACTIVE_ACCESS = `a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now())`;
const isIsoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime());
const notFuture = (v) => new Date(v) <= new Date();
const escapeLike = (s) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

// Pharmacies only ever get a short pharmacy-scope window; clinical institutions get the longer one.
const scopeFor = (user) =>
  (user.capabilities || []).includes('view_records') ? 'clinical' : 'pharmacy';
const accessExpiry = (scope, override) => {
  if (override) return new Date(Date.now() + cfg.overrideAccessHours * 3600 * 1000);
  if (scope === 'pharmacy') return new Date(Date.now() + cfg.pharmacyAccessHours * 3600 * 1000);
  return cfg.clinicalAccessDays > 0 ? new Date(Date.now() + cfg.clinicalAccessDays * 86400 * 1000) : null;
};

router.param('id', (req, res, next, value) =>
  /^\d+$/.test(value) ? next() : res.status(400).json({ message: 'Invalid id.' })
);

/* ------------------------------------------------------------------------------ */
/* 1. SEARCH: the only thing an institution can do before a patient is checked in   */
/* ------------------------------------------------------------------------------ */
// Returns name + MASKED contact details only. Needs either the patient's JAMEDIS ID, or last name AND
// date of birth, so nobody can browse or harvest the patient list.
router.get('/search', requireRole(...CHECKIN_ROLES), requireCapability('check_in'), searchLimiter, async (req, res, next) => {
  try {
    const { jamedis_id, last_name, first_name, dob } = req.query;
    let where;
    let params;
    let mode;

    if (jamedis_id) {
      const id = String(jamedis_id).trim().toUpperCase();
      if (!/^JM-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(id)) return res.status(400).json({ message: 'A JAMEDIS ID looks like JM-XXXX-XXXX.' });
      where = 'p.jamedis_id = $1';
      params = [id];
      mode = 'jamedis_id';
    } else if (last_name && dob) {
      if (String(last_name).trim().length < 2 || !isIsoDate(dob)) {
        return res.status(400).json({ message: 'Enter the last name and a valid date of birth.' });
      }
      where = 'lower(p.last_name) = lower($1) AND p.date_of_birth = $2';
      params = [String(last_name).trim(), dob];
      if (first_name && String(first_name).trim()) {
        params.push(`${escapeLike(String(first_name).trim())}%`);
        where += ` AND lower(p.first_name) LIKE lower($${params.length})`;
      }
      mode = 'name_dob';
    } else {
      return res.status(400).json({ message: 'Search by JAMEDIS ID, or by last name together with date of birth.' });
    }

    params.push(req.user.institution_id);
    const { rows } = await db.query(
      `SELECT p.id, p.first_name, p.last_name, p.phone, p.email,
              EXISTS (SELECT 1 FROM patient_accounts pa
                       WHERE pa.patient_id = p.id AND pa.status = 'active' AND pa.totp_enabled) AS has_2fa,
              EXISTS (SELECT 1 FROM patient_institution_access a
                       WHERE a.patient_id = p.id AND a.institution_id = $${params.length} AND ${ACTIVE_ACCESS}) AS checked_in
         FROM patients p
        WHERE ${where}
        ORDER BY p.last_name, p.first_name
        LIMIT 10`,
      params
    );

    res.locals.auditAction = 'patient.search';
    res.locals.auditDetails = { mode, results: rows.length };
    res.json({
      results: rows.map((r) => ({
        id: r.id,
        first_name: r.first_name,
        last_name: r.last_name,
        masked_phone: maskPhone(r.phone),
        masked_email: maskEmail(r.email),
        has_2fa: r.has_2fa,
        checked_in: r.checked_in,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/* ------------------------------------------------------------------------------ */
/* 2. CHECK-IN: verify the patient, then (and only then) open access                */
/* ------------------------------------------------------------------------------ */
router.post('/check-in', requireRole(...CHECKIN_ROLES), requireCapability('check_in'), checkInLimiter, async (req, res, next) => {
  try {
    const { patient_id, method, code, id_type, id_last4, reason } = req.body || {};
    const patientId = parseInt(patient_id, 10);
    if (!Number.isInteger(patientId)) return res.status(400).json({ message: 'Choose a patient first.' });
    res.locals.auditPatientId = patientId;

    const { rows: found } = await db.query(
      `SELECT p.id, p.first_name, p.last_name,
              EXISTS (SELECT 1 FROM patient_accounts pa WHERE pa.patient_id = p.id AND pa.status = 'active' AND pa.totp_enabled) AS has_2fa
         FROM patients p WHERE p.id = $1`,
      [patientId]
    );
    const patient = found[0];
    if (!patient) return res.status(404).json({ message: 'Patient not found.' });

    const scope = scopeFor(req.user);
    let verification;
    let needsReview = false;
    let overrideReason = null;

    if (method === 'totp') {
      // Normal path: the patient reads the 6-digit code from THEIR authenticator app.
      const result = await verifyPatientTotp(patientId, code);
      if (!result.ok) {
        const f = totpFailureResponse(result.reason);
        res.locals.auditAction = `patient.checkin_failed_${result.reason}`;
        return res.status(f.status).json({ message: f.message, can_override: result.reason === 'no_2fa' });
      }
      verification = 'patient_totp';
    } else if (method === 'override') {
      // Fallback: no code available. Staff must have checked a government photo ID.
      if (!ID_TYPES.includes(id_type)) return res.status(400).json({ message: 'Choose the type of photo ID you checked.' });
      if (patient.has_2fa) {
        // The patient HAS an authenticator, so only a clinician may bypass it, for an emergency, with a reason.
        if (!['doctor', 'nurse'].includes(req.user.role)) {
          return res.status(403).json({ message: 'Ask the patient for their verification code. Only doctors and nurses can use emergency access.' });
        }
        if (!reason || String(reason).trim().length < 15) {
          return res.status(400).json({ message: 'Emergency access needs a written reason (at least 15 characters).' });
        }
        verification = 'emergency';
        overrideReason = String(reason).trim().slice(0, 500);
      } else {
        verification = 'photo_id_override';
        overrideReason = (reason && String(reason).trim().slice(0, 500)) || 'Patient has no authenticator app yet; photo ID checked in person.';
      }
      needsReview = true;
    } else {
      return res.status(400).json({ message: 'Choose how the patient is being verified.' });
    }

    const expires = accessExpiry(scope, needsReview);
    await db.withTx(async (c) => {
      await c.query(
        `INSERT INTO patient_institution_access
           (patient_id, institution_id, checked_in_by_user_id, scope, status, verification_method,
            expires_at, needs_review, override_reason, checked_in_at)
         VALUES ($1, $2, $3, $4, 'active', $5, $6, $7, $8, now())
         ON CONFLICT (patient_id, institution_id) DO UPDATE SET
            checked_in_by_user_id = EXCLUDED.checked_in_by_user_id, scope = EXCLUDED.scope, status = 'active',
            verification_method = EXCLUDED.verification_method, expires_at = EXCLUDED.expires_at,
            needs_review = EXCLUDED.needs_review, override_reason = EXCLUDED.override_reason,
            checked_in_at = now(), revoked_at = NULL, revoked_by_patient = FALSE`,
        [patientId, req.user.institution_id, req.user.id, scope, verification, expires, needsReview, overrideReason]
      );
      if (needsReview) {
        await c.query(
          `INSERT INTO patient_identity_verifications (patient_id, institution_id, verified_by_user_id, id_type, id_last4)
           VALUES ($1, $2, $3, $4, $5)`,
          [patientId, req.user.institution_id, req.user.id, id_type, id_last4 ? String(id_last4).slice(-4) : null]
        );
      }
    });

    res.locals.auditAction = `patient.checkin_${verification}`;
    res.locals.auditDetails = { scope, needs_review: needsReview };
    res.status(201).json({
      message: needsReview
        ? 'Patient checked in with a temporary override. An administrator will review this check-in.'
        : 'Patient verified and checked in.',
      scope,
      patient: { id: patient.id, first_name: patient.first_name, last_name: patient.last_name },
    });
  } catch (err) {
    next(err);
  }
});

/* ------------------------------------------------------------------------------ */
/* 3. REGISTER a brand-new patient (first visit anywhere on JAMEDIS)                */
/* ------------------------------------------------------------------------------ */
router.post('/register', requireRole(...CHECKIN_ROLES), requireCapability('check_in'), checkInLimiter, async (req, res, next) => {
  try {
    const b = req.body || {};
    const trn = String(b.trn || '').replace(/[\s-]/g, '');
    if (!b.first_name?.trim() || !b.last_name?.trim()) return res.status(400).json({ message: 'First and last name are required.' });
    if (!/^\d{9}$/.test(trn)) return res.status(400).json({ message: 'TRN must be exactly 9 digits.' });
    if (!isIsoDate(b.dob) || !notFuture(b.dob)) return res.status(400).json({ message: 'Enter a valid date of birth.' });
    if (!ID_TYPES.includes(b.id_type) || b.id_checked !== true) {
      return res.status(400).json({ message: 'Confirm that you checked the patient\'s government photo ID.' });
    }
    if (b.consent !== true) return res.status(400).json({ message: 'Confirm that the patient has consented to a digital health record.' });

    const scope = scopeFor(req.user);
    const claimCode = newClaimCode();

    const result = await db.withTx(async (c) => {
      let patient;
      for (let attempt = 0; attempt < 5 && !patient; attempt += 1) {
        await c.query('SAVEPOINT try_insert');
        try {
          const ins = await c.query(
            `INSERT INTO patients
               (jamedis_id, trn, first_name, last_name, date_of_birth, phone, email, address,
                is_photo_verified, consent_given, consent_at, registered_by_institution_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, TRUE, now(), $9)
             RETURNING id, jamedis_id, first_name, last_name`,
            [newJamedisId(), trn, b.first_name.trim(), b.last_name.trim(), b.dob,
             b.phone?.trim() || null, b.email?.trim().toLowerCase() || null, b.address?.trim() || null, req.user.institution_id]
          );
          await c.query('RELEASE SAVEPOINT try_insert');
          patient = ins.rows[0];
        } catch (err) {
          await c.query('ROLLBACK TO SAVEPOINT try_insert');
          // Clash on jamedis_id: retry with a fresh ID. Anything else (e.g. duplicate TRN): give up.
          if (err.code === '23505' && err.constraint === 'patients_jamedis_id_key') continue;
          throw err;
        }
      }
      if (!patient) throw new Error('Could not generate a unique JAMEDIS ID');

      await c.query(
        `INSERT INTO patient_institution_access
           (patient_id, institution_id, checked_in_by_user_id, scope, status, verification_method, expires_at)
         VALUES ($1, $2, $3, $4, 'active', 'photo_id_registration', $5)`,
        [patient.id, req.user.institution_id, req.user.id, scope, accessExpiry(scope, false)]
      );
      await c.query(
        `INSERT INTO patient_identity_verifications (patient_id, institution_id, verified_by_user_id, id_type, id_last4)
         VALUES ($1, $2, $3, $4, $5)`,
        [patient.id, req.user.institution_id, req.user.id, b.id_type, b.id_last4 ? String(b.id_last4).slice(-4) : null]
      );
      await c.query(
        `INSERT INTO patient_claim_codes (patient_id, code_hash, institution_id, created_by_user_id, expires_at)
         VALUES ($1, $2, $3, $4, now() + interval '7 days')`,
        [patient.id, sha256(normalizeCode(claimCode)), req.user.institution_id, req.user.id]
      );
      return patient;
    });

    res.locals.auditPatientId = result.id;
    res.locals.auditAction = 'patient.registered';
    res.status(201).json({
      message: 'Patient registered and checked in.',
      scope,
      patient: result,
      // Shown ONCE. Give it to the patient; they use it with their JAMEDIS ID to create a portal account.
      claim_code: claimCode,
      claim_expires_in_days: 7,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({
        message: 'A patient with this TRN may already be registered. Search by last name and date of birth, then verify the patient instead.',
      });
    }
    next(err);
  }
});

/* ------------------------------------------------------------------------------ */
/* 4. Everything below needs an ACTIVE check-in at the caller's institution          */
/* ------------------------------------------------------------------------------ */
router.get('/', requireRole(...CLINICAL_ROLES), requireCapability('view_records'), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT p.id, p.jamedis_id, p.trn, p.first_name, p.last_name, p.date_of_birth, p.profile_photo_url,
              p.is_photo_verified, p.consent_given, p.created_at,
              a.checked_in_at, a.verification_method, a.needs_review, a.expires_at,
              EXISTS (SELECT 1 FROM clinical_notes n WHERE n.patient_id = p.id AND n.is_critical_illness) AS has_critical_illness
         FROM patients p
         JOIN patient_institution_access a
           ON a.patient_id = p.id AND a.institution_id = $1 AND a.scope = 'clinical' AND ${ACTIVE_ACCESS}
        ORDER BY a.checked_in_at DESC`,
      [req.user.institution_id]
    );
    res.locals.auditAction = 'patient.list';
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireRole(...CLINICAL_ROLES), requireCapability('view_records'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT p.id, p.jamedis_id, p.trn, p.first_name, p.last_name, p.date_of_birth, p.profile_photo_url,
              p.is_photo_verified, p.phone, p.email, p.address, p.consent_given, p.consent_at, p.created_at,
              a.checked_in_at, a.verification_method, a.needs_review, a.expires_at
         FROM patients p JOIN patient_institution_access a ON a.patient_id = p.id AND a.institution_id = $2
        WHERE p.id = $1`,
      [req.patientId, req.user.institution_id]
    );
    res.locals.auditAction = 'patient.view';
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole(...CLINICAL_ROLES), requireCapability('view_records'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const sets = [];
    const params = [req.patientId];
    const add = (col, val) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };

    if (b.first_name !== undefined) {
      if (!String(b.first_name).trim()) return res.status(400).json({ message: 'First name cannot be empty.' });
      add('first_name', String(b.first_name).trim());
    }
    if (b.last_name !== undefined) {
      if (!String(b.last_name).trim()) return res.status(400).json({ message: 'Last name cannot be empty.' });
      add('last_name', String(b.last_name).trim());
    }
    if (b.date_of_birth !== undefined) {
      if (!isIsoDate(b.date_of_birth) || !notFuture(b.date_of_birth)) return res.status(400).json({ message: 'Enter a valid date of birth.' });
      add('date_of_birth', b.date_of_birth);
    }
    if (b.profile_photo_url !== undefined) {
      const url = String(b.profile_photo_url).trim();
      if (url && !/^https:\/\//i.test(url)) return res.status(400).json({ message: 'The photo link must start with https://' });
      add('profile_photo_url', url || null);
    }
    if (b.is_photo_verified !== undefined) add('is_photo_verified', Boolean(b.is_photo_verified));
    if (sets.length === 0) return res.status(400).json({ message: 'Nothing to update.' });

    await db.query(`UPDATE patients SET ${sets.join(', ')} WHERE id = $1`, params);
    const { rows } = await db.query(
      `SELECT p.id, p.jamedis_id, p.trn, p.first_name, p.last_name, p.date_of_birth, p.profile_photo_url,
              p.is_photo_verified, p.phone, p.email, p.address, p.consent_given, p.consent_at, p.created_at,
              a.checked_in_at
         FROM patients p JOIN patient_institution_access a ON a.patient_id = p.id AND a.institution_id = $2
        WHERE p.id = $1`,
      [req.patientId, req.user.institution_id]
    );
    res.locals.auditAction = 'patient.update';
    res.locals.auditDetails = { fields: Object.keys(b) };
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// PERMANENTLY deletes a patient profile and everything attached to it. The audit log keeps the record that it happened.
router.delete('/:id', requireRole('doctor'), requireCapability('view_records'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { confirm_jamedis_id: confirmId, reason } = req.body || {};
    const { rows } = await db.query('SELECT id, jamedis_id, registered_by_institution_id FROM patients WHERE id = $1', [req.patientId]);
    const patient = rows[0];
    if (!patient) return res.status(404).json({ message: 'Patient not found.' });

    if (String(confirmId || '').trim().toUpperCase() !== patient.jamedis_id) {
      return res.status(400).json({ message: "Type the patient's JAMEDIS ID exactly to confirm." });
    }
    if (String(reason || '').trim().length < 5) {
      return res.status(400).json({ message: 'Give a reason for deleting this profile (at least 5 characters).' });
    }
    if (patient.registered_by_institution_id !== req.user.institution_id) {
      return res.status(403).json({ message: 'Only the institution that registered this patient can delete the profile.' });
    }
    // Another institution also holds records: deleting would erase THEIR records too.
    const shared = await db.query(
      `SELECT 1 FROM patient_institution_access WHERE patient_id = $1 AND institution_id <> $2
       UNION ALL
       SELECT 1 FROM clinical_notes WHERE patient_id = $1 AND institution_id <> $2
       LIMIT 1`,
      [req.patientId, req.user.institution_id]
    );
    if (shared.rows[0]) {
      return res.status(409).json({ message: 'Another institution also holds records for this patient, so the profile cannot be deleted here. Ask a platform administrator.' });
    }

    await db.query('DELETE FROM patients WHERE id = $1', [req.patientId]); // related rows go too (ON DELETE CASCADE)
    res.locals.auditAction = 'patient.delete';
    res.locals.auditDetails = { jamedis_id: patient.jamedis_id, reason: String(reason).trim().slice(0, 200) };
    res.json({ message: 'Patient profile deleted.' });
  } catch (err) {
    next(err);
  }
});

/* ------------------------------- Clinical notes ------------------------------- */
router.get('/:id/notes', requireRole('doctor', 'nurse'), requireCapability('view_records'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const isDoctor = req.user.role === 'doctor';
    const { rows } = await db.query(
      `SELECT n.id, n.is_critical_illness, n.summary_for_nurses,
              CASE WHEN $2 THEN n.full_medical_notes ELSE NULL END AS full_medical_notes,
              n.created_at, u.first_name || ' ' || u.last_name AS author_name, i.name AS institution_name
         FROM clinical_notes n
         JOIN users u ON u.id = n.author_id
         JOIN institutions i ON i.id = n.institution_id
        WHERE n.patient_id = $1
        ORDER BY n.created_at DESC`,
      [req.patientId, isDoctor]
    );
    res.locals.auditAction = 'patient.notes_view';
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/notes', requireRole('doctor'), requireCapability('write_notes'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { is_critical_illness, summary_for_nurses, full_medical_notes } = req.body || {};
    const summary = String(summary_for_nurses || '').trim();
    const full = String(full_medical_notes || '').trim();
    if (!summary && !full) return res.status(400).json({ message: 'Write a summary or full notes.' });
    if (summary.length > 5000 || full.length > 20000) return res.status(400).json({ message: 'The note is too long.' });

    const { rows } = await db.query(
      `INSERT INTO clinical_notes (patient_id, author_id, institution_id, is_critical_illness, summary_for_nurses, full_medical_notes)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [req.patientId, req.user.id, req.user.institution_id, Boolean(is_critical_illness), summary || null, full || null]
    );
    res.locals.auditAction = 'patient.note_added';
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    next(err);
  }
});

/* -------------------------------- Prescriptions -------------------------------- */
router.get('/:id/prescriptions', requireRole('doctor', 'nurse'), requireCapability('view_records'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT rx.id, rx.medication_name, rx.dosage, rx.instructions, rx.quantity, rx.refills_allowed, rx.valid_until,
              rx.is_active, rx.shared_with_patient, rx.created_at,
              d.first_name || ' ' || d.last_name AS doctor_name, i.name AS institution_name,
              (SELECT count(*)::int FROM prescription_dispenses x WHERE x.prescription_id = rx.id) AS fills_used
         FROM prescriptions rx
         JOIN users d ON d.id = rx.doctor_id
         JOIN institutions i ON i.id = rx.institution_id
        WHERE rx.patient_id = $1
        ORDER BY rx.created_at DESC`,
      [req.patientId]
    );
    res.locals.auditAction = 'patient.prescriptions_view';
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/prescriptions', requireRole('doctor'), requireCapability('prescribe'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { medication_name, dosage, instructions, quantity, refills_allowed, shared_with_patient } = req.body || {};
    if (!medication_name?.trim() || !dosage?.trim()) return res.status(400).json({ message: 'Medication and dosage are required.' });
    const qty = quantity === undefined || quantity === '' || quantity === null ? null : parseInt(quantity, 10);
    const refills = refills_allowed === undefined || refills_allowed === '' ? 0 : parseInt(refills_allowed, 10);
    if (qty !== null && (!Number.isInteger(qty) || qty < 1)) return res.status(400).json({ message: 'Quantity must be a positive number.' });
    if (!Number.isInteger(refills) || refills < 0 || refills > 12) return res.status(400).json({ message: 'Refills must be between 0 and 12.' });

    const { rows } = await db.query(
      `INSERT INTO prescriptions
         (patient_id, doctor_id, institution_id, medication_name, dosage, instructions, quantity, refills_allowed,
          valid_until, shared_with_patient)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE + 180, $9) RETURNING id`,
      [req.patientId, req.user.id, req.user.institution_id, medication_name.trim(), dosage.trim(),
       instructions?.trim() || null, qty, refills, Boolean(shared_with_patient)]
    );
    res.locals.auditAction = 'patient.prescription_added';
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    next(err);
  }
});

// Share/hide, stop/restart, or change the dosage (a change is written to prescription_revisions).
router.patch('/:id/prescriptions/:rxId', requireRole('doctor'), requireCapability('prescribe'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const rxId = parseInt(req.params.rxId, 10);
    const { rows } = await db.query('SELECT * FROM prescriptions WHERE id = $1 AND patient_id = $2', [rxId, req.patientId]);
    const rx = rows[0];
    if (!rx) return res.status(404).json({ message: 'Prescription not found.' });
    // Only the prescribing institution may change a prescription.
    if (rx.institution_id !== req.user.institution_id) {
      return res.status(403).json({ message: 'Only the institution that wrote this prescription can change it.' });
    }

    const { shared_with_patient, is_active, dosage, reason } = req.body || {};
    await db.withTx(async (c) => {
      if (shared_with_patient !== undefined) await c.query('UPDATE prescriptions SET shared_with_patient = $2 WHERE id = $1', [rxId, Boolean(shared_with_patient)]);
      if (is_active !== undefined) await c.query('UPDATE prescriptions SET is_active = $2 WHERE id = $1', [rxId, Boolean(is_active)]);
      if (dosage !== undefined && dosage.trim() !== rx.dosage) {
        if (!reason?.trim()) throw Object.assign(new Error('reason'), { userMessage: 'Give a reason for changing the dosage.' });
        await c.query('UPDATE prescriptions SET dosage = $2 WHERE id = $1', [rxId, dosage.trim()]);
        await c.query(
          `INSERT INTO prescription_revisions (prescription_id, changed_by_user_id, old_dosage, new_dosage, reason)
           VALUES ($1, $2, $3, $4, $5)`,
          [rxId, req.user.id, rx.dosage, dosage.trim(), reason.trim().slice(0, 500)]
        );
      }
    });
    res.locals.auditAction = 'patient.prescription_updated';
    res.json({ message: 'Prescription updated.' });
  } catch (err) {
    if (err.userMessage) return res.status(400).json({ message: err.userMessage });
    next(err);
  }
});

/* ------------------------------ Health summary -------------------------------- */
router.get('/:id/health-records', requireRole('doctor', 'nurse'), requireCapability('view_records'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT h.id, h.category, h.title, h.detail, h.recorded_on, h.shared_with_patient, h.created_at,
              u.first_name || ' ' || u.last_name AS recorded_by_name
         FROM health_records h JOIN users u ON u.id = h.recorded_by_user_id
        WHERE h.patient_id = $1 ORDER BY h.category, h.created_at DESC`,
      [req.patientId]
    );
    res.locals.auditAction = 'patient.health_records_view';
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/health-records', requireRole('doctor'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { category, title, detail, recorded_on, shared_with_patient } = req.body || {};
    if (!['allergy', 'immunization', 'condition'].includes(category) || !title?.trim()) {
      return res.status(400).json({ message: 'Choose a type and enter a name.' });
    }
    if (recorded_on && !isIsoDate(recorded_on)) return res.status(400).json({ message: 'Enter a valid date.' });
    const { rows } = await db.query(
      `INSERT INTO health_records (patient_id, category, title, detail, recorded_on, recorded_by_user_id, institution_id, shared_with_patient)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [req.patientId, category, title.trim(), detail?.trim() || null, recorded_on || null, req.user.id, req.user.institution_id, Boolean(shared_with_patient)]
    );
    res.locals.auditAction = 'patient.health_record_added';
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/health-records/:recordId', requireRole('doctor'), requireAccess('clinical'), async (req, res, next) => {
  try {
    const { rowCount } = await db.query(
      'UPDATE health_records SET shared_with_patient = $3 WHERE id = $1 AND patient_id = $2',
      [parseInt(req.params.recordId, 10), req.patientId, Boolean((req.body || {}).shared_with_patient)]
    );
    if (!rowCount) return res.status(404).json({ message: 'Entry not found.' });
    res.locals.auditAction = 'patient.health_record_updated';
    res.json({ message: 'Updated.' });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/health-records/:recordId', requireRole('doctor'), requireAccess('clinical'), async (req, res, next) => {
  try {
    // Only entries written by your own institution can be removed.
    const { rowCount } = await db.query(
      'DELETE FROM health_records WHERE id = $1 AND patient_id = $2 AND institution_id = $3',
      [parseInt(req.params.recordId, 10), req.patientId, req.user.institution_id]
    );
    if (!rowCount) return res.status(404).json({ message: 'Entry not found, or it was recorded by another institution.' });
    res.locals.auditAction = 'patient.health_record_removed';
    res.json({ message: 'Removed.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
