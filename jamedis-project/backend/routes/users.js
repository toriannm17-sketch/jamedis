const express = require('express');
const db = require('../db');
const { hashPassword, passwordProblem } = require('../lib/security');
const { rolesFor } = require('../lib/format');
const { requireStaff, requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(requireStaff, requireAdmin);

const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 190;

// Administrators only ever see and change users of THEIR OWN institution.
router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT id, first_name, last_name, email, role, is_active, is_institution_admin, license_number,
              last_login_at, created_at
         FROM users WHERE institution_id = $1 ORDER BY created_at ASC`,
      [req.user.institution_id]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { first_name, last_name, email, password, role, license_number } = req.body || {};
    if (!first_name?.trim() || !last_name?.trim() || !isEmail(email)) {
      return res.status(400).json({ message: 'Name and a valid email are required.' });
    }
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ message: problem });
    const allowed = rolesFor(req.user.institution_type);
    if (!allowed.includes(role)) return res.status(400).json({ message: `Role must be one of: ${allowed.join(', ')}.` });
    if (role === 'pharmacist' && !license_number?.trim()) {
      return res.status(400).json({ message: 'Pharmacists must have a licence number.' });
    }

    await db.query(
      `INSERT INTO users (institution_id, role, email, password_hash, first_name, last_name, license_number)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [req.user.institution_id, role, email.trim().toLowerCase(), await hashPassword(password),
       first_name.trim(), last_name.trim(), license_number?.trim() || null]
    );
    res.locals.auditAction = 'user.created';
    res.status(201).json({ message: `Account created for ${first_name.trim()}.` });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'An account with this email already exists.' });
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid user.' });
    if (id === req.user.id) return res.status(400).json({ message: 'You cannot change your own role or status.' });

    const { rows } = await db.query('SELECT id, role FROM users WHERE id = $1 AND institution_id = $2', [id, req.user.institution_id]);
    if (!rows[0]) return res.status(404).json({ message: 'User not found.' });

    const { role, is_active, license_number } = req.body || {};
    const sets = [];
    const params = [id];
    if (role !== undefined) {
      if (!rolesFor(req.user.institution_type).includes(role)) return res.status(400).json({ message: 'That role is not available at your institution.' });
      params.push(role);
      sets.push(`role = $${params.length}`);
    }
    if (is_active !== undefined) {
      params.push(Boolean(is_active));
      sets.push(`is_active = $${params.length}`);
    }
    if (license_number !== undefined) {
      params.push(String(license_number).trim() || null);
      sets.push(`license_number = $${params.length}`);
    }
    if (sets.length === 0) return res.status(400).json({ message: 'Nothing to update.' });

    // Role or status changes sign the user out everywhere straight away.
    await db.query(`UPDATE users SET ${sets.join(', ')}, token_version = token_version + 1 WHERE id = $1`, params);
    res.locals.auditAction = 'user.updated';
    res.locals.auditDetails = { target_user_id: id, changed: Object.keys(req.body || {}) };
    res.json({ message: 'User updated.' });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/reset-password', async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const problem = passwordProblem((req.body || {}).new_password);
    if (problem) return res.status(400).json({ message: problem });

    const { rowCount } = await db.query(
      `UPDATE users SET password_hash = $3, token_version = token_version + 1, failed_login_count = 0, locked_until = NULL
        WHERE id = $1 AND institution_id = $2`,
      [id, req.user.institution_id, await hashPassword(req.body.new_password)]
    );
    if (!rowCount) return res.status(404).json({ message: 'User not found.' });
    res.locals.auditAction = 'user.password_reset';
    res.locals.auditDetails = { target_user_id: id };
    res.json({ message: 'Password reset. The user has been signed out everywhere.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
