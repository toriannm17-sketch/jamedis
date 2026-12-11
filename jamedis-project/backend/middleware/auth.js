const db = require('../db');
const { verifyToken } = require('../lib/security');

const bearer = (req) => {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
};

/* ------------------------------ Staff session ------------------------------ */
// Verifies the signed token AND re-checks the database on every request, so deactivating a user,
// suspending an institution or bumping token_version takes effect immediately.
async function requireStaff(req, res, next) {
  try {
    const token = bearer(req);
    if (!token) return res.status(401).json({ message: 'Please sign in to continue.' });

    let payload;
    try {
      payload = verifyToken(token, 'staff');
    } catch {
      return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
    }

    const { rows } = await db.query(
      `SELECT u.id, u.institution_id, u.role, u.email, u.first_name, u.last_name, u.license_number,
              u.is_active, u.is_institution_admin, u.token_version,
              i.name AS institution_name, i.type AS institution_type, i.status AS institution_status,
              i.capabilities
         FROM users u
         JOIN institutions i ON i.id = u.institution_id
        WHERE u.id = $1`,
      [payload.sub]
    );
    const u = rows[0];
    if (!u || !u.is_active || u.institution_status !== 'approved' || u.token_version !== payload.tv) {
      return res.status(401).json({ message: 'Your session is no longer valid. Please sign in again.' });
    }

    req.user = {
      ...u,
      name: `${u.first_name} ${u.last_name}`,
      is_admin: u.role === 'admin' || u.is_institution_admin,
      is_superadmin: u.role === 'superadmin',
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ message: 'Your role does not allow this action.' });

const requireAdmin = (req, res, next) =>
  req.user.is_admin ? next() : res.status(403).json({ message: 'Administrator access is required.' });

const requireSuperadmin = (req, res, next) =>
  req.user.is_superadmin ? next() : res.status(403).json({ message: 'Platform administrator access is required.' });

const requireCapability = (cap) => (req, res, next) =>
  (req.user.capabilities || []).includes(cap)
    ? next()
    : res.status(403).json({ message: 'Your institution type is not allowed to use this feature.' });

/* ------------------------- Per-patient access check ------------------------- */
// The core privacy rule: a patient's record is only readable while this institution holds an
// ACTIVE, unexpired check-in for them with the right scope. Used by every /patients/:id route.
const requireAccess = (scope = 'clinical', param = 'id') => async (req, res, next) => {
  try {
    const patientId = parseInt(req.params[param], 10);
    if (!Number.isInteger(patientId)) return res.status(400).json({ message: 'Invalid patient.' });

    res.locals.auditPatientId = patientId;
    const { rows } = await db.query(
      `SELECT * FROM patient_institution_access
        WHERE patient_id = $1 AND institution_id = $2 AND scope = $3
          AND status = 'active' AND (expires_at IS NULL OR expires_at > now())`,
      [patientId, req.user.institution_id, scope]
    );
    if (!rows[0]) {
      return res.status(403).json({
        message: 'This patient is not checked in at your institution. Verify the patient first.',
      });
    }
    req.access = rows[0];
    req.patientId = patientId;
    return next();
  } catch (err) {
    return next(err);
  }
};

/* ------------------------------ Patient session ----------------------------- */
async function requirePatient(req, res, next) {
  try {
    const token = bearer(req);
    if (!token) return res.status(401).json({ message: 'Please sign in to continue.' });

    let payload;
    try {
      payload = verifyToken(token, 'patient');
    } catch {
      return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
    }

    const { rows } = await db.query(
      `SELECT pa.id AS account_id, pa.status, pa.email, p.id AS patient_id, p.jamedis_id, p.first_name, p.last_name
         FROM patient_accounts pa JOIN patients p ON p.id = pa.patient_id
        WHERE pa.id = $1`,
      [payload.sub]
    );
    const acc = rows[0];
    if (!acc || acc.status !== 'active') {
      return res.status(401).json({ message: 'Your session is no longer valid. Please sign in again.' });
    }
    req.patientAccount = acc;
    res.locals.auditPatientId = acc.patient_id;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requireStaff, requireRole, requireAdmin, requireSuperadmin, requireCapability, requireAccess, requirePatient,
};
