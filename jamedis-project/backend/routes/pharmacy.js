const express = require('express');
const db = require('../db');
const { requireStaff, requireRole, requireCapability, requireAccess } = require('../middleware/auth');

const router = express.Router();
router.use(requireStaff, requireCapability('dispense'));

const PHARMACY_ROLES = ['pharmacist', 'staff'];

// Prescriptions a pharmacy may act on: active, in date, with their fill history.
const RX_SQL = `
  SELECT rx.id, rx.medication_name, rx.dosage, rx.instructions, rx.quantity, rx.refills_allowed, rx.valid_until,
         rx.created_at, d.first_name || ' ' || d.last_name AS doctor_name,
         i.name AS prescriber_institution, i.contact_number AS prescriber_phone,
         (SELECT count(*)::int FROM prescription_dispenses x WHERE x.prescription_id = rx.id) AS fills_used,
         (SELECT max(x.dispensed_at) FROM prescription_dispenses x WHERE x.prescription_id = rx.id) AS last_dispensed_at,
         (SELECT q.id FROM prescription_queries q WHERE q.prescription_id = rx.id AND q.status <> 'resolved'
           ORDER BY q.id DESC LIMIT 1) AS open_query_id,
         (SELECT q.status FROM prescription_queries q WHERE q.prescription_id = rx.id AND q.status <> 'resolved'
           ORDER BY q.id DESC LIMIT 1) AS open_query_status
    FROM prescriptions rx
    JOIN users d ON d.id = rx.doctor_id
    JOIN institutions i ON i.id = rx.institution_id
   WHERE rx.patient_id = $1 AND rx.is_active AND (rx.valid_until IS NULL OR rx.valid_until >= CURRENT_DATE)
   ORDER BY rx.created_at DESC`;

const withDispenseState = (rx) => {
  const remaining = 1 + rx.refills_allowed - rx.fills_used;
  return {
    ...rx,
    fills_remaining: Math.max(remaining, 0),
    // A prescription is on hold while the prescriber has not yet answered the pharmacist's question.
    on_hold: rx.open_query_status === 'open',
    can_dispense: remaining > 0 && rx.open_query_status !== 'open',
  };
};

// Patients this pharmacy has verified and that are still inside the access window.
router.get('/patients', requireRole(...PHARMACY_ROLES), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT p.id, p.first_name, p.last_name, p.date_of_birth, a.checked_in_at, a.expires_at, a.needs_review,
              (SELECT count(*)::int FROM prescriptions rx
                WHERE rx.patient_id = p.id AND rx.is_active AND (rx.valid_until IS NULL OR rx.valid_until >= CURRENT_DATE)
                  AND 1 + rx.refills_allowed > (SELECT count(*) FROM prescription_dispenses x WHERE x.prescription_id = rx.id)) AS pending_prescriptions
         FROM patients p
         JOIN patient_institution_access a
           ON a.patient_id = p.id AND a.institution_id = $1 AND a.scope = 'pharmacy'
          AND a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now())
        ORDER BY a.checked_in_at DESC`,
      [req.user.institution_id]
    );
    res.locals.auditAction = 'pharmacy.patient_list';
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Pharmacist's whole view of a patient: name, allergies (safety) and prescriptions. Nothing else.
router.get('/patients/:id', requireRole(...PHARMACY_ROLES), requireAccess('pharmacy'), async (req, res, next) => {
  try {
    const [patient, allergies, rx] = await Promise.all([
      db.query('SELECT id, first_name, last_name, date_of_birth, profile_photo_url, is_photo_verified FROM patients WHERE id = $1', [req.patientId]),
      db.query(`SELECT id, title, detail FROM health_records WHERE patient_id = $1 AND category = 'allergy' ORDER BY title`, [req.patientId]),
      db.query(RX_SQL, [req.patientId]),
    ]);
    res.locals.auditAction = 'pharmacy.patient_view';
    res.json({
      patient: patient.rows[0],
      access_expires_at: req.access.expires_at,
      allergies: allergies.rows,
      prescriptions: rx.rows.map(withDispenseState),
    });
  } catch (err) {
    next(err);
  }
});

// Hand over medication. Only a licensed pharmacist, only for a checked-in patient, only while fills remain.
router.post('/prescriptions/:rxId/dispense', requireRole('pharmacist'), async (req, res, next) => {
  try {
    if (!req.user.license_number) {
      return res.status(403).json({ message: 'Your pharmacist licence number is missing. Ask your administrator to add it.' });
    }
    const rxId = parseInt(req.params.rxId, 10);
    if (!Number.isInteger(rxId)) return res.status(400).json({ message: 'Invalid prescription.' });

    const result = await db.withTx(async (c) => {
      const { rows } = await c.query('SELECT * FROM prescriptions WHERE id = $1 FOR UPDATE', [rxId]);
      const rx = rows[0];
      if (!rx) return { status: 404, message: 'Prescription not found.' };

      const { rows: access } = await c.query(
        `SELECT 1 FROM patient_institution_access
          WHERE patient_id = $1 AND institution_id = $2 AND scope = 'pharmacy'
            AND status = 'active' AND (expires_at IS NULL OR expires_at > now())`,
        [rx.patient_id, req.user.institution_id]
      );
      if (!access[0]) return { status: 403, message: 'Verify this patient again before dispensing.', patientId: rx.patient_id };

      if (!rx.is_active) return { status: 409, message: 'This prescription has been stopped by the prescriber.', patientId: rx.patient_id };
      if (rx.valid_until && new Date(rx.valid_until) < new Date(new Date().toISOString().slice(0, 10))) {
        return { status: 409, message: 'This prescription has expired.', patientId: rx.patient_id };
      }
      const { rows: open } = await c.query(`SELECT 1 FROM prescription_queries WHERE prescription_id = $1 AND status = 'open'`, [rxId]);
      if (open[0]) return { status: 409, message: 'On hold: the prescriber has not yet answered your question about this prescription.', patientId: rx.patient_id };

      const { rows: used } = await c.query('SELECT count(*)::int AS n FROM prescription_dispenses WHERE prescription_id = $1', [rxId]);
      if (used[0].n >= 1 + rx.refills_allowed) return { status: 409, message: 'No fills remaining on this prescription.', patientId: rx.patient_id };

      const note = String((req.body || {}).note || '').trim().slice(0, 255) || null;
      await c.query(
        `INSERT INTO prescription_dispenses (prescription_id, pharmacy_institution_id, pharmacist_user_id, quantity_dispensed, note)
         VALUES ($1, $2, $3, $4, $5)`,
        [rxId, req.user.institution_id, req.user.id, rx.quantity, note]
      );
      return { status: 201, message: `${rx.medication_name} dispensed.`, patientId: rx.patient_id, fillsUsed: used[0].n + 1 };
    });

    res.locals.auditPatientId = result.patientId || null;
    res.locals.auditAction = result.status === 201 ? 'prescription.dispensed' : 'prescription.dispense_refused';
    res.locals.auditDetails = { prescription_id: rxId };
    return res.status(result.status).json({ message: result.message });
  } catch (err) {
    return next(err);
  }
});

// Ask the prescriber a question or request a small change. Opens a conversation about this prescription.
router.post('/prescriptions/:rxId/queries', requireRole('pharmacist'), async (req, res, next) => {
  try {
    const rxId = parseInt(req.params.rxId, 10);
    const subject = String((req.body || {}).subject || '').trim();
    const body = String((req.body || {}).body || '').trim();
    if (subject.length < 3 || subject.length > 150) return res.status(400).json({ message: 'Give the question a short subject.' });
    if (body.length < 5 || body.length > 2000) return res.status(400).json({ message: 'Write your question (up to 2000 characters).' });

    const { rows } = await db.query('SELECT id, patient_id, doctor_id, institution_id FROM prescriptions WHERE id = $1', [rxId]);
    const rx = rows[0];
    if (!rx) return res.status(404).json({ message: 'Prescription not found.' });
    res.locals.auditPatientId = rx.patient_id;

    const { rows: access } = await db.query(
      `SELECT 1 FROM patient_institution_access
        WHERE patient_id = $1 AND institution_id = $2 AND scope = 'pharmacy'
          AND status = 'active' AND (expires_at IS NULL OR expires_at > now())`,
      [rx.patient_id, req.user.institution_id]
    );
    if (!access[0]) return res.status(403).json({ message: 'Verify this patient before contacting the prescriber.' });

    const { rows: existing } = await db.query(
      `SELECT id FROM prescription_queries WHERE prescription_id = $1 AND pharmacy_institution_id = $2 AND status <> 'resolved'`,
      [rxId, req.user.institution_id]
    );
    if (existing[0]) return res.status(409).json({ message: 'You already have an open question on this prescription.', query_id: existing[0].id });

    const id = await db.withTx(async (c) => {
      const q = await c.query(
        `INSERT INTO prescription_queries
           (prescription_id, patient_id, pharmacy_institution_id, opened_by_user_id,
            prescriber_institution_id, prescriber_user_id, subject)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [rxId, rx.patient_id, req.user.institution_id, req.user.id, rx.institution_id, rx.doctor_id, subject]
      );
      await c.query('INSERT INTO prescription_query_messages (query_id, sender_user_id, body) VALUES ($1, $2, $3)', [q.rows[0].id, req.user.id, body]);
      return q.rows[0].id;
    });
    res.locals.auditAction = 'prescription.query_opened';
    res.locals.auditDetails = { prescription_id: rxId, query_id: id };
    res.status(201).json({ message: 'Your question was sent to the prescriber.', query_id: id });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
