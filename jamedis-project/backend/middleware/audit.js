const db = require('../db');

// Logs EVERY API request to audit_logs after the response is sent (including denied ones).
// It never stores request bodies, passwords, codes or query strings (they can contain patient data).
// Route handlers can enrich the entry through res.locals:
//   auditAction, auditPatientId, auditUserId, auditInstitutionId, auditDetails
module.exports = function audit(req, res, next) {
  if (req.method === 'OPTIONS' || req.originalUrl.startsWith('/api/health')) return next();

  res.on('finish', async () => {
    try {
      const staff = req.user;
      const patient = req.patientAccount;
      const actorType = staff ? 'staff' : patient ? 'patient' : res.locals.auditUserId ? 'staff' : 'anonymous';
      const path = req.originalUrl.split('?')[0].slice(0, 180);
      const action = res.locals.auditAction || `${req.method} ${path}`;

      await db.query(
        `INSERT INTO audit_logs
           (user_id, institution_id, patient_account_id, actor_type, action, patient_id, ip_address, status_code, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          staff ? staff.id : res.locals.auditUserId || null,
          staff ? staff.institution_id : res.locals.auditInstitutionId || null,
          patient ? patient.account_id : null,
          actorType,
          String(action).slice(0, 255),
          res.locals.auditPatientId || null,
          String(req.ip || '').replace(/^::ffff:/, '').slice(0, 45),
          res.statusCode,
          res.locals.auditDetails ? JSON.stringify(res.locals.auditDetails) : null,
        ]
      );
    } catch (err) {
      // An audit failure must never crash a request that was already answered.
      console.error('[audit] could not write audit log:', err.message);
    }
  });

  next();
};
