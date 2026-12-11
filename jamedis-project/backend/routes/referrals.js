const express = require('express');
const db = require('../db');
const { maskTrn } = require('../lib/security');
const { requireStaff, requireRole, requireCapability } = require('../middleware/auth');

const router = express.Router();
router.use(requireStaff, requireRole('doctor', 'nurse'), requireCapability('refer'));

// Referrals involving the caller's institution. Accepting a referral does NOT open the patient's record:
// the receiving institution must still check the patient in with the patient's own verification.
router.get('/', async (req, res, next) => {
  try {
    const inst = req.user.institution_id;
    const { rows } = await db.query(
      `SELECT r.id, r.patient_id, r.urgency, r.reason, r.status, r.response_note, r.created_at,
              CASE WHEN r.to_institution_id = $1 THEN 'incoming' ELSE 'outgoing' END AS direction,
              p.first_name || ' ' || p.last_name AS patient_name, p.trn,
              fi.name AS from_institution_name, ti.name AS to_institution_name,
              u.first_name || ' ' || u.last_name AS created_by_name
         FROM referrals r
         JOIN patients p ON p.id = r.patient_id
         JOIN institutions fi ON fi.id = r.from_institution_id
         JOIN institutions ti ON ti.id = r.to_institution_id
         JOIN users u ON u.id = r.created_by_user_id
        WHERE r.from_institution_id = $1 OR r.to_institution_id = $1
        ORDER BY r.created_at DESC
        LIMIT 200`,
      [inst]
    );
    res.locals.auditAction = 'referral.list';
    // The receiving side sees the TRN masked: the full number is only visible once they check the patient in.
    res.json(rows.map(({ trn, ...r }) => ({ ...r, patient_trn: r.direction === 'incoming' ? maskTrn(trn) : trn })));
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('doctor', 'nurse'), async (req, res, next) => {
  try {
    const { patient_id, to_institution_id, urgency, reason } = req.body || {};
    const patientId = parseInt(patient_id, 10);
    const toId = parseInt(to_institution_id, 10);
    if (!Number.isInteger(patientId) || !Number.isInteger(toId)) return res.status(400).json({ message: 'Choose a patient and an institution.' });
    if (!['routine', 'urgent', 'emergency'].includes(urgency || 'routine')) return res.status(400).json({ message: 'Invalid urgency.' });
    const why = String(reason || '').trim();
    if (!why || why.length > 2000) return res.status(400).json({ message: 'Write the reason for the referral (up to 2000 characters).' });
    if (toId === req.user.institution_id) return res.status(400).json({ message: 'Choose a different institution.' });
    res.locals.auditPatientId = patientId;

    // You can only refer a patient who is currently checked in at YOUR institution.
    const { rows: access } = await db.query(
      `SELECT 1 FROM patient_institution_access
        WHERE patient_id = $1 AND institution_id = $2 AND scope = 'clinical'
          AND status = 'active' AND (expires_at IS NULL OR expires_at > now())`,
      [patientId, req.user.institution_id]
    );
    if (!access[0]) return res.status(403).json({ message: 'This patient is not checked in at your institution.' });

    const { rows: target } = await db.query(
      `SELECT id FROM institutions WHERE id = $1 AND status = 'approved' AND 'refer' = ANY(capabilities)`,
      [toId]
    );
    if (!target[0]) return res.status(400).json({ message: 'That institution cannot receive referrals.' });

    const { rows: dup } = await db.query(
      `SELECT 1 FROM referrals WHERE patient_id = $1 AND to_institution_id = $2 AND status = 'pending'`,
      [patientId, toId]
    );
    if (dup[0]) return res.status(409).json({ message: 'A referral for this patient is already pending there.' });

    await db.query(
      `INSERT INTO referrals (patient_id, from_institution_id, to_institution_id, created_by_user_id, urgency, reason)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [patientId, req.user.institution_id, toId, req.user.id, urgency || 'routine', why]
    );
    res.locals.auditAction = 'referral.sent';
    res.status(201).json({ message: 'Referral sent.' });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { status, response_note } = req.body || {};
    const { rows } = await db.query('SELECT * FROM referrals WHERE id = $1', [id]);
    const r = rows[0];
    if (!r || (r.from_institution_id !== req.user.institution_id && r.to_institution_id !== req.user.institution_id)) {
      return res.status(404).json({ message: 'Referral not found.' });
    }
    res.locals.auditPatientId = r.patient_id;

    const incoming = r.to_institution_id === req.user.institution_id;
    const note = String(response_note || '').trim().slice(0, 500) || null;
    let allowed = false;
    if (incoming && req.user.role === 'doctor') {
      allowed = (r.status === 'pending' && ['accepted', 'declined'].includes(status)) ||
                (r.status === 'accepted' && status === 'completed');
    } else if (!incoming) {
      allowed = r.status === 'pending' && status === 'cancelled';
    }
    if (!allowed) return res.status(403).json({ message: 'You cannot make that change to this referral.' });

    await db.query(
      `UPDATE referrals SET status = $2, response_note = COALESCE($3, response_note),
              responded_by_user_id = $4, responded_at = now() WHERE id = $1`,
      [id, status, note, req.user.id]
    );
    res.locals.auditAction = `referral.${status}`;
    res.json({ message: status === 'accepted' ? 'Referral accepted. Check the patient in when they arrive.' : `Referral ${status}.` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
