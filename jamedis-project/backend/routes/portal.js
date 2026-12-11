const express = require('express');
const db = require('../db');
const cfg = require('../lib/config');
const {
  hashPassword, verifyPassword, DUMMY_HASH, passwordProblem, sha256, safeEqual,
  newRecoveryCode, normalizeCode, encryptSecret, decryptSecret, signToken, verifyToken,
} = require('../lib/security');
const totp = require('../lib/totp');
const { verifyPatientTotp, totpFailureResponse } = require('../lib/patient2fa');
const { requirePatient } = require('../middleware/auth');
const { authLimiter } = require('../lib/limits');

const router = express.Router();
const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 190;

/* ----------------------------------------------------------------------------------- */
/* Create an account: needs the JAMEDIS ID + the one-time claim code from the institution */
/* ----------------------------------------------------------------------------------- */
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { jamedis_id, claim_code, email, password } = req.body || {};
    const problem = passwordProblem(password);
    if (!isEmail(email)) return res.status(400).json({ message: 'Enter a valid email address.' });
    if (problem) return res.status(400).json({ message: problem });

    const generic = { message: 'We could not verify those details. Check your JAMEDIS ID and claim code, or ask your clinic for a new code.' };
    const { rows: pts } = await db.query('SELECT id, first_name, last_name FROM patients WHERE jamedis_id = $1', [String(jamedis_id || '').trim().toUpperCase()]);
    const patient = pts[0];
    if (!patient) return res.status(400).json(generic);
    res.locals.auditPatientId = patient.id;

    const { rows: claims } = await db.query(
      `SELECT id, code_hash FROM patient_claim_codes
        WHERE patient_id = $1 AND used_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 1`,
      [patient.id]
    );
    if (!claims[0] || !safeEqual(sha256(normalizeCode(claim_code)), claims[0].code_hash)) {
      res.locals.auditAction = 'portal.register_failed';
      return res.status(400).json(generic);
    }

    const { rows: existing } = await db.query('SELECT id, status FROM patient_accounts WHERE patient_id = $1', [patient.id]);
    if (existing[0] && existing[0].status === 'active') {
      return res.status(409).json({ message: 'This patient already has a portal account. Use sign in instead.' });
    }

    const secret = totp.newSecret();
    const hash = await hashPassword(password);
    const clean = email.trim().toLowerCase();
    let accountId;
    if (existing[0]) {
      // An earlier set-up was never finished: restart it with the new details.
      await db.query(
        `UPDATE patient_accounts SET email = $2, password_hash = $3, totp_secret_enc = $4, totp_enabled = FALSE WHERE id = $1`,
        [existing[0].id, clean, hash, encryptSecret(secret)]
      );
      accountId = existing[0].id;
    } else {
      const ins = await db.query(
        `INSERT INTO patient_accounts (patient_id, email, password_hash, status, totp_secret_enc)
         VALUES ($1, $2, $3, 'pending', $4) RETURNING id`,
        [patient.id, clean, hash, encryptSecret(secret)]
      );
      accountId = ins.rows[0].id;
    }

    const uri = totp.keyUri(clean, secret);
    res.locals.auditAction = 'portal.register_step1';
    return res.status(201).json({
      setup_token: signToken({ sub: accountId, claim: claims[0].id }, 'patient-setup', '30m'),
      otpauth_uri: uri,
      qr_data_url: await totp.qrDataUrl(uri),
      manual_key: secret,
    });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'That email is already used by another account.' });
    return next(err);
  }
});

// Step 2: the patient proves their authenticator app works by entering a code. Then the account goes live.
router.post('/register/confirm', authLimiter, async (req, res, next) => {
  try {
    const { setup_token, code } = req.body || {};
    let payload;
    try {
      payload = verifyToken(setup_token, 'patient-setup');
    } catch {
      return res.status(401).json({ message: 'This set-up expired. Start again.' });
    }

    const { rows } = await db.query('SELECT id, patient_id, totp_secret_enc FROM patient_accounts WHERE id = $1 AND status = $2', [payload.sub, 'pending']);
    const acc = rows[0];
    if (!acc) return res.status(400).json({ message: 'Nothing to confirm. Start again.' });
    res.locals.auditPatientId = acc.patient_id;

    const step = totp.checkStep(code, decryptSecret(acc.totp_secret_enc));
    if (step === null) return res.status(401).json({ message: 'That code is not right. Check the code in your app and try again.' });

    const recovery = Array.from({ length: 8 }, newRecoveryCode);
    await db.withTx(async (c) => {
      await c.query(`UPDATE patient_accounts SET status = 'active', totp_enabled = TRUE, last_totp_step = $2 WHERE id = $1`, [acc.id, step]);
      await c.query('UPDATE patient_claim_codes SET used_at = now() WHERE id = $1', [payload.claim]);
      await c.query('DELETE FROM patient_recovery_codes WHERE account_id = $1', [acc.id]);
      for (const code of recovery) {
        await c.query('INSERT INTO patient_recovery_codes (account_id, code_hash) VALUES ($1, $2)', [acc.id, sha256(normalizeCode(code))]);
      }
    });
    res.locals.auditAction = 'portal.register_complete';
    return res.json({ message: 'Your account is ready.', recovery_codes: recovery });
  } catch (err) {
    return next(err);
  }
});

/* -------------------------------- Sign in -------------------------------- */
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!isEmail(email) || typeof password !== 'string' || !password) return res.status(400).json({ message: 'Email and password are required.' });

    const { rows } = await db.query('SELECT * FROM patient_accounts WHERE lower(email) = lower($1)', [email.trim()]);
    const acc = rows[0];
    if (acc) res.locals.auditPatientId = acc.patient_id;

    if (acc && acc.locked_until && new Date(acc.locked_until) > new Date()) {
      return res.status(423).json({ message: 'Too many failed attempts. Try again in 15 minutes.' });
    }
    const ok = await verifyPassword(password, acc ? acc.password_hash : DUMMY_HASH);
    if (!acc || !ok) {
      if (acc) {
        await db.query(
          `UPDATE patient_accounts SET failed_login_count = failed_login_count + 1,
                  locked_until = CASE WHEN failed_login_count + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END
            WHERE id = $1`,
          [acc.id]
        );
      }
      res.locals.auditAction = 'portal.login_failed';
      return res.status(401).json({ message: 'Invalid email or password.' });
    }
    if (acc.status !== 'active') return res.status(403).json({ message: 'Finish setting up your account first, or ask your clinic for a new claim code.' });

    res.locals.auditAction = 'portal.password_ok';
    return res.json({ requires_2fa: true, method: 'totp', challenge_token: signToken({ sub: acc.id }, 'patient-2fa', '5m') });
  } catch (err) {
    return next(err);
  }
});

// 2FA on EVERY sign-in: a code from the authenticator app, or one of the saved recovery codes.
router.post('/verify-2fa', authLimiter, async (req, res, next) => {
  try {
    const { challenge_token, code, recovery_code } = req.body || {};
    let payload;
    try {
      payload = verifyToken(challenge_token, 'patient-2fa');
    } catch {
      return res.status(401).json({ message: 'This sign-in expired. Please start again.' });
    }
    const { rows } = await db.query(
      `SELECT pa.id, pa.patient_id, p.first_name, p.last_name, p.jamedis_id
         FROM patient_accounts pa JOIN patients p ON p.id = pa.patient_id WHERE pa.id = $1 AND pa.status = 'active'`,
      [payload.sub]
    );
    const acc = rows[0];
    if (!acc) return res.status(401).json({ message: 'Please sign in again.' });
    res.locals.auditPatientId = acc.patient_id;

    if (recovery_code) {
      const { rowCount } = await db.query(
        `UPDATE patient_recovery_codes SET used_at = now()
          WHERE account_id = $1 AND code_hash = $2 AND used_at IS NULL`,
        [acc.id, sha256(normalizeCode(recovery_code))]
      );
      if (!rowCount) return res.status(401).json({ message: 'That recovery code is not valid.' });
      res.locals.auditAction = 'portal.login_recovery_code';
    } else {
      const result = await verifyPatientTotp(acc.patient_id, code);
      if (!result.ok) {
        const f = totpFailureResponse(result.reason);
        res.locals.auditAction = `portal.2fa_failed_${result.reason}`;
        return res.status(f.status).json({ message: f.message });
      }
      res.locals.auditAction = 'portal.login_success';
    }

    await db.query('UPDATE patient_accounts SET last_login_at = now(), failed_login_count = 0, locked_until = NULL WHERE id = $1', [acc.id]);
    return res.json({
      token: signToken({ sub: acc.id }, 'patient', '1h'),
      patient: { id: acc.patient_id, first_name: acc.first_name, name: `${acc.first_name} ${acc.last_name}`, jamedis_id: acc.jamedis_id },
    });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------- Signed-in patient (read-only) ------------------------- */
router.use(requirePatient);

router.get('/summary', async (req, res, next) => {
  try {
    const pid = req.patientAccount.patient_id;
    const [hr, rx] = await Promise.all([
      db.query(
        `SELECT id, category, title, detail, recorded_on FROM health_records
          WHERE patient_id = $1 AND shared_with_patient ORDER BY title`, [pid]),
      db.query(
        `SELECT rx.id, rx.medication_name, rx.dosage, d.first_name || ' ' || d.last_name AS doctor_name
           FROM prescriptions rx JOIN users d ON d.id = rx.doctor_id
          WHERE rx.patient_id = $1 AND rx.is_active AND rx.shared_with_patient ORDER BY rx.created_at DESC`, [pid]),
    ]);
    res.locals.auditAction = 'portal.summary_view';
    res.json({
      jamedis_id: req.patientAccount.jamedis_id,
      allergies: hr.rows.filter((r) => r.category === 'allergy'),
      immunizations: hr.rows.filter((r) => r.category === 'immunization'),
      conditions: hr.rows.filter((r) => r.category === 'condition'),
      medications: rx.rows,
    });
  } catch (err) {
    next(err);
  }
});

// Who can currently see my record
router.get('/access', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT a.id, i.name AS institution_name, i.type AS institution_type, a.scope, a.checked_in_at, a.expires_at,
              a.verification_method, a.needs_review
         FROM patient_institution_access a JOIN institutions i ON i.id = a.institution_id
        WHERE a.patient_id = $1 AND a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now())
        ORDER BY a.checked_in_at DESC`,
      [req.patientAccount.patient_id]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/access/:id/revoke', async (req, res, next) => {
  try {
    const { rowCount } = await db.query(
      `UPDATE patient_institution_access SET status = 'revoked', revoked_at = now(), revoked_by_patient = TRUE
        WHERE id = $1 AND patient_id = $2 AND status = 'active'`,
      [parseInt(req.params.id, 10), req.patientAccount.patient_id]
    );
    if (!rowCount) return res.status(404).json({ message: 'Access not found.' });
    res.locals.auditAction = 'portal.access_revoked';
    res.json({ message: 'Access removed. The institution can no longer open your record.' });
  } catch (err) {
    next(err);
  }
});

// Who has looked at my record (transparency)
router.get('/activity', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT a.id, a.action, a."timestamp", i.name AS institution_name
         FROM audit_logs a LEFT JOIN institutions i ON i.id = a.institution_id
        WHERE a.patient_id = $1 AND a.actor_type = 'staff' AND a.status_code < 400
          AND a.action LIKE ANY (ARRAY['patient.%', 'pharmacy.%', 'prescription.%'])
        ORDER BY a."timestamp" DESC LIMIT 25`,
      [req.patientAccount.patient_id]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
