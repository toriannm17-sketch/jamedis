const express = require('express');
const db = require('../db');
const { requireStaff, requireRole, requireCapability } = require('../middleware/auth');

const router = express.Router();
router.use(requireStaff, requireCapability('message_prescriber'), requireRole('doctor', 'nurse', 'pharmacist'));

const isPharmacy = (user) => (user.capabilities || []).includes('dispense');

// A user can only open conversations that belong to their own institution (either side).
const loadQuery = async (id, user) => {
  const { rows } = await db.query(
    `SELECT q.*, rx.medication_name, rx.dosage, rx.instructions, rx.is_active,
            ph.name AS pharmacy_name, pr.name AS prescriber_institution_name,
            op.first_name || ' ' || op.last_name AS opened_by_name,
            pu.first_name || ' ' || pu.last_name AS prescriber_name,
            p.first_name, p.last_name,
            EXISTS (SELECT 1 FROM patient_institution_access a
                     WHERE a.patient_id = q.patient_id AND a.institution_id = $2 AND a.status = 'active'
                       AND (a.expires_at IS NULL OR a.expires_at > now())) AS can_see_patient
       FROM prescription_queries q
       JOIN prescriptions rx ON rx.id = q.prescription_id
       JOIN institutions ph ON ph.id = q.pharmacy_institution_id
       JOIN institutions pr ON pr.id = q.prescriber_institution_id
       JOIN users op ON op.id = q.opened_by_user_id
       JOIN users pu ON pu.id = q.prescriber_user_id
       JOIN patients p ON p.id = q.patient_id
      WHERE q.id = $1 AND (q.pharmacy_institution_id = $2 OR q.prescriber_institution_id = $2)`,
    [id, user.institution_id]
  );
  return rows[0];
};

// Patient identity is only shown to an institution that currently has the patient checked in.
const patientLabel = (q) => (q.can_see_patient ? `${q.first_name} ${q.last_name}` : `${q.first_name[0]}. ${q.last_name[0]}. (not checked in)`);

router.get('/', async (req, res, next) => {
  try {
    const side = isPharmacy(req.user) ? 'q.pharmacy_institution_id' : 'q.prescriber_institution_id';
    const { rows } = await db.query(
      `SELECT q.id, q.subject, q.status, q.created_at, q.resolved_at, rx.medication_name, rx.dosage,
              p.first_name, p.last_name,
              ph.name AS pharmacy_name, pr.name AS prescriber_institution_name,
              EXISTS (SELECT 1 FROM patient_institution_access a WHERE a.patient_id = q.patient_id AND a.institution_id = $1
                        AND a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now())) AS can_see_patient,
              (SELECT count(*)::int FROM prescription_query_messages m WHERE m.query_id = q.id) AS message_count,
              (SELECT max(m.created_at) FROM prescription_query_messages m WHERE m.query_id = q.id) AS last_message_at
         FROM prescription_queries q
         JOIN prescriptions rx ON rx.id = q.prescription_id
         JOIN patients p ON p.id = q.patient_id
         JOIN institutions ph ON ph.id = q.pharmacy_institution_id
         JOIN institutions pr ON pr.id = q.prescriber_institution_id
        WHERE ${side} = $1
        ORDER BY (q.status = 'resolved'), last_message_at DESC NULLS LAST
        LIMIT 100`,
      [req.user.institution_id]
    );
    res.locals.auditAction = 'queries.list';
    res.json(rows.map((q) => ({
      id: q.id, subject: q.subject, status: q.status, created_at: q.created_at, last_message_at: q.last_message_at,
      message_count: q.message_count, medication_name: q.medication_name, dosage: q.dosage,
      patient_label: patientLabel(q),
      counterpart: isPharmacy(req.user) ? q.prescriber_institution_name : q.pharmacy_name,
    })));
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const q = await loadQuery(parseInt(req.params.id, 10), req.user);
    if (!q) return res.status(404).json({ message: 'Conversation not found.' });
    const { rows: messages } = await db.query(
      `SELECT m.id, m.body, m.is_system, m.created_at, u.first_name || ' ' || u.last_name AS sender_name,
              i.name AS sender_institution
         FROM prescription_query_messages m
         JOIN users u ON u.id = m.sender_user_id JOIN institutions i ON i.id = u.institution_id
        WHERE m.query_id = $1 ORDER BY m.created_at ASC, m.id ASC`,
      [q.id]
    );
    res.locals.auditAction = 'queries.view';
    res.locals.auditDetails = { query_id: q.id };
    res.json({
      id: q.id, subject: q.subject, status: q.status, created_at: q.created_at,
      patient_label: patientLabel(q),
      prescription: { id: q.prescription_id, medication_name: q.medication_name, dosage: q.dosage, instructions: q.instructions, is_active: q.is_active },
      pharmacy_name: q.pharmacy_name,
      prescriber_institution_name: q.prescriber_institution_name,
      prescriber_name: q.prescriber_name,
      opened_by_name: q.opened_by_name,
      viewer_side: q.pharmacy_institution_id === req.user.institution_id ? 'pharmacy' : 'prescriber',
      can_reply: q.pharmacy_institution_id === req.user.institution_id || req.user.role === 'doctor',
      can_adjust: req.user.role === 'doctor' && q.prescriber_institution_id === req.user.institution_id && q.can_see_patient && q.is_active,
      messages,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/messages', async (req, res, next) => {
  try {
    const q = await loadQuery(parseInt(req.params.id, 10), req.user);
    if (!q) return res.status(404).json({ message: 'Conversation not found.' });
    if (q.status === 'resolved') return res.status(409).json({ message: 'This conversation is resolved.' });
    const body = String((req.body || {}).body || '').trim();
    if (!body || body.length > 2000) return res.status(400).json({ message: 'Write a message (up to 2000 characters).' });

    const fromPrescriber = q.prescriber_institution_id === req.user.institution_id;
    // Nurses at the prescribing institution may read but only doctors answer for the prescriber.
    if (fromPrescriber && req.user.role !== 'doctor') return res.status(403).json({ message: 'Only doctors can reply for the prescriber.' });

    await db.withTx(async (c) => {
      await c.query('INSERT INTO prescription_query_messages (query_id, sender_user_id, body) VALUES ($1, $2, $3)', [q.id, req.user.id, body]);
      // Prescriber reply -> "answered" (lifts the dispensing hold). Pharmacy follow-up -> back to "open".
      await c.query('UPDATE prescription_queries SET status = $2 WHERE id = $1', [q.id, fromPrescriber ? 'answered' : 'open']);
    });
    res.locals.auditPatientId = q.patient_id;
    res.locals.auditAction = 'queries.message_sent';
    res.locals.auditDetails = { query_id: q.id };
    res.status(201).json({ message: 'Message sent.' });
  } catch (err) {
    next(err);
  }
});

// The prescriber makes the small change the pharmacist asked for, without leaving the conversation.
router.post('/:id/adjust', requireRole('doctor'), async (req, res, next) => {
  try {
    const q = await loadQuery(parseInt(req.params.id, 10), req.user);
    if (!q) return res.status(404).json({ message: 'Conversation not found.' });
    if (q.prescriber_institution_id !== req.user.institution_id || !q.can_see_patient) {
      return res.status(403).json({ message: 'Only the prescribing institution, with the patient checked in, can adjust this prescription.' });
    }
    if (!q.is_active) return res.status(409).json({ message: 'This prescription is no longer active.' });
    const dosage = String((req.body || {}).dosage || '').trim();
    const reason = String((req.body || {}).reason || '').trim();
    if (!dosage || dosage.length > 100) return res.status(400).json({ message: 'Enter the corrected dosage (up to 100 characters).' });
    if (reason.length < 5) return res.status(400).json({ message: 'Give a short reason for the change.' });
    if (dosage === q.dosage) return res.status(400).json({ message: 'The dosage is already set to that value.' });

    await db.withTx(async (c) => {
      await c.query('UPDATE prescriptions SET dosage = $2 WHERE id = $1', [q.prescription_id, dosage]);
      await c.query(
        `INSERT INTO prescription_revisions (prescription_id, changed_by_user_id, old_dosage, new_dosage, reason) VALUES ($1, $2, $3, $4, $5)`,
        [q.prescription_id, req.user.id, q.dosage, dosage, reason.slice(0, 500)]
      );
      await c.query(
        `INSERT INTO prescription_query_messages (query_id, sender_user_id, body, is_system) VALUES ($1, $2, $3, TRUE)`,
        [q.id, req.user.id, `Dosage changed from "${q.dosage}" to "${dosage}". Reason: ${reason}`]
      );
      await c.query(`UPDATE prescription_queries SET status = 'answered' WHERE id = $1`, [q.id]);
    });
    res.locals.auditPatientId = q.patient_id;
    res.locals.auditAction = 'prescription.adjusted_via_query';
    res.locals.auditDetails = { prescription_id: q.prescription_id, query_id: q.id };
    res.json({ message: 'Prescription updated and the pharmacist has been notified.' });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const q = await loadQuery(parseInt(req.params.id, 10), req.user);
    if (!q) return res.status(404).json({ message: 'Conversation not found.' });
    if ((req.body || {}).status !== 'resolved') return res.status(400).json({ message: 'Only "resolved" is allowed.' });
    await db.query(`UPDATE prescription_queries SET status = 'resolved', resolved_at = now() WHERE id = $1`, [q.id]);
    res.locals.auditPatientId = q.patient_id;
    res.locals.auditAction = 'queries.resolved';
    res.locals.auditDetails = { query_id: q.id };
    res.json({ message: 'Marked as resolved.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
