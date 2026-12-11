const express = require('express');
const db = require('../db');
const { requireStaff } = require('../middleware/auth');

const router = express.Router();
router.use(requireStaff);

const ACTIVE = `status = 'active' AND (expires_at IS NULL OR expires_at > now())`;
const TODAY = `(checked_in_at AT TIME ZONE 'America/Jamaica')::date = (now() AT TIME ZONE 'America/Jamaica')::date`;
const one = async (sql, params) => (await db.query(sql, params)).rows[0].n;

// GET /api/dashboard/stats : which cards come back depends on the signed-in role.
router.get('/dashboard/stats', async (req, res, next) => {
  try {
    const inst = req.user.institution_id;
    const caps = req.user.capabilities || [];
    const stats = {};

    stats.total_patients = await one(`SELECT count(*)::int AS n FROM patient_institution_access WHERE institution_id = $1 AND ${ACTIVE}`, [inst]);
    stats.checked_in_today = await one(`SELECT count(*)::int AS n FROM patient_institution_access WHERE institution_id = $1 AND ${ACTIVE} AND ${TODAY}`, [inst]);

    if (caps.includes('refer') && ['doctor', 'nurse'].includes(req.user.role)) {
      stats.pending_referrals = await one(`SELECT count(*)::int AS n FROM referrals WHERE to_institution_id = $1 AND status = 'pending'`, [inst]);
    }
    if (caps.includes('view_records') && ['doctor', 'nurse'].includes(req.user.role)) {
      stats.critical_patients = await one(
        `SELECT count(DISTINCT n.patient_id)::int AS n FROM clinical_notes n
           JOIN patient_institution_access a ON a.patient_id = n.patient_id AND a.institution_id = $1 AND a.scope = 'clinical' AND ${ACTIVE.replace(/status/g, 'a.status').replace(/expires_at/g, 'a.expires_at')}
          WHERE n.is_critical_illness`, [inst]);
      stats.active_prescriptions = await one(
        `SELECT count(*)::int AS n FROM prescriptions rx
           JOIN patient_institution_access a ON a.patient_id = rx.patient_id AND a.institution_id = $1 AND a.scope = 'clinical' AND ${ACTIVE.replace(/status/g, 'a.status').replace(/expires_at/g, 'a.expires_at')}
          WHERE rx.is_active`, [inst]);
      stats.open_queries = await one(`SELECT count(*)::int AS n FROM prescription_queries WHERE prescriber_institution_id = $1 AND status = 'open'`, [inst]);
    }
    if (caps.includes('dispense')) {
      stats.dispensed_today = await one(
        `SELECT count(*)::int AS n FROM prescription_dispenses
          WHERE pharmacy_institution_id = $1 AND (dispensed_at AT TIME ZONE 'America/Jamaica')::date = (now() AT TIME ZONE 'America/Jamaica')::date`, [inst]);
      stats.open_queries = await one(`SELECT count(*)::int AS n FROM prescription_queries WHERE pharmacy_institution_id = $1 AND status <> 'resolved'`, [inst]);
    }
    if (req.user.is_admin) {
      stats.total_users = await one('SELECT count(*)::int AS n FROM users WHERE institution_id = $1', [inst]);
      stats.inactive_users = await one('SELECT count(*)::int AS n FROM users WHERE institution_id = $1 AND NOT is_active', [inst]);
      stats.checkins_to_review = await one(
        `SELECT count(*)::int AS n FROM patient_institution_access WHERE institution_id = $1 AND needs_review AND ${ACTIVE}`, [inst]);
    }
    res.locals.auditAction = 'dashboard.stats';
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

// GET /api/audit-logs : administrators see their whole institution; everyone else only their own actions.
router.get('/audit-logs', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const scope = req.user.is_admin ? 'institution' : 'self';
    const where = scope === 'institution' ? 'a.institution_id = $1' : 'a.user_id = $1';
    const param = scope === 'institution' ? req.user.institution_id : req.user.id;

    const [rows, total] = await Promise.all([
      db.query(
        `SELECT a.id, a.user_id, a.action, a.patient_id, a.ip_address, a.status_code, a."timestamp",
                u.first_name || ' ' || u.last_name AS user_name
           FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
          WHERE ${where}
          ORDER BY a."timestamp" DESC, a.id DESC
          LIMIT $2 OFFSET $3`,
        [param, limit, offset]
      ),
      db.query(`SELECT count(*)::int AS n FROM audit_logs a WHERE ${where}`, [param]),
    ]);
    res.json({ logs: rows.rows, total: total.rows[0].n, scope });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
