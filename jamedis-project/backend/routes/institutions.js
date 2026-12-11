const express = require('express');
const db = require('../db');
const { hashPassword, passwordProblem } = require('../lib/security');
const { sendMail } = require('../lib/mailer');
const { capabilitiesFor } = require('../lib/format');
const { requireStaff, requireSuperadmin } = require('../middleware/auth');
const { publicFormLimiter } = require('../lib/limits');
const cfg = require('../lib/config');

const router = express.Router();

// The registration form's labels -> database type + ownership.
const ORG_TYPES = {
  'Public Hospital': { type: 'hospital', ownership: 'public' },
  'Private Hospital': { type: 'hospital', ownership: 'private' },
  Clinic: { type: 'clinic', ownership: null },
  'Private Practice': { type: 'private', ownership: 'private' },
  Specialist: { type: 'specialist', ownership: null },
  Pharmacy: { type: 'pharmacy', ownership: null },
};
const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 190;

/* Public: approved institutions (signup dropdown, referral picker) */
router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT id, name, type FROM institutions
        WHERE status = 'approved' AND NOT ('platform_admin' = ANY(capabilities))
        ORDER BY name ASC`
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

/* Public: an institution applies to join JAMEDIS. Nothing is active until a platform admin approves it. */
router.post('/register', publicFormLimiter, async (req, res, next) => {
  try {
    const b = req.body || {};
    const org = ORG_TYPES[b.organisation_type];
    if (!org) return res.status(400).json({ message: 'Choose a valid type of organisation.' });
    if (!b.institution_name?.trim() || !b.registration_number?.trim() || !b.primary_doctor_name?.trim() ||
        !b.contact_phone?.trim() || !b.physical_address?.trim()) {
      return res.status(400).json({ message: 'All fields are required.' });
    }
    if (!isEmail(b.contact_email)) return res.status(400).json({ message: 'Enter a valid contact email.' });
    const problem = passwordProblem(b.password);
    if (problem) return res.status(400).json({ message: problem });

    const nameParts = b.primary_doctor_name.replace(/^Dr\.?\s+/i, '').trim().split(/\s+/);
    const firstName = nameParts[0];
    const lastName = nameParts.slice(1).join(' ') || nameParts[0];
    const passwordHash = await hashPassword(b.password);

    await db.withTx(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO institutions
           (name, type, ownership, address, contact_number, contact_email, registration_number,
            primary_contact_name, status, capabilities)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9) RETURNING id`,
        [
          b.institution_name.trim(), org.type, org.ownership, b.physical_address.trim(), b.contact_phone.trim(),
          b.contact_email.trim().toLowerCase(), b.registration_number.trim(), b.primary_doctor_name.trim(),
          capabilitiesFor(org.type),
        ]
      );
      // The applicant becomes the first user: a doctor (or pharmacist) who can also manage staff.
      await c.query(
        `INSERT INTO users (institution_id, role, email, password_hash, first_name, last_name,
                            license_number, is_active, is_institution_admin)
         VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, TRUE)`,
        [
          rows[0].id, org.type === 'pharmacy' ? 'pharmacist' : 'doctor', b.contact_email.trim().toLowerCase(),
          passwordHash, firstName, lastName, b.license_number?.trim() || null,
        ]
      );
    });
    res.locals.auditAction = 'institution.registration_submitted';
    return res.status(201).json({ message: 'Registration submitted for approval.' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ message: 'That registration number or email is already in use.' });
    }
    return next(err);
  }
});

/* ------------------- Platform administrator (JAMEDIS operators) ------------------- */
router.get('/admin/list', requireStaff, requireSuperadmin, async (req, res, next) => {
  try {
    const status = ['pending', 'approved', 'rejected', 'suspended'].includes(req.query.status) ? req.query.status : 'pending';
    const { rows } = await db.query(
      `SELECT id, name, type, ownership, address, contact_number, contact_email, registration_number,
              primary_contact_name, status, created_at
         FROM institutions
        WHERE status = $1 AND NOT ('platform_admin' = ANY(capabilities))
        ORDER BY created_at ASC`,
      [status]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/admin/:id/:decision(approve|reject|suspend)', requireStaff, requireSuperadmin, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { decision } = req.params;
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid institution.' });

    const status = { approve: 'approved', reject: 'rejected', suspend: 'suspended' }[decision];
    const { rows } = await db.query(
      `UPDATE institutions
          SET status = $2, approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE approved_at END
        WHERE id = $1 AND NOT ('platform_admin' = ANY(capabilities))
        RETURNING id, name, contact_email, primary_contact_name`,
      [id, status]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Institution not found.' });

    if (decision === 'approve') {
      // Activate the applicant's account; everyone else at the institution is approved by their administrator.
      await db.query('UPDATE users SET is_active = TRUE WHERE institution_id = $1 AND is_institution_admin', [id]);
      if (rows[0].contact_email) {
        await sendMail({
          to: rows[0].contact_email,
          subject: 'Your JAMEDIS registration was approved',
          text:
            `Hello ${rows[0].primary_contact_name || ''},\n\n${rows[0].name} has been approved on JAMEDIS.\n` +
            `Sign in here: ${cfg.clientOrigins[0]}/login\n\nYou will be asked for an email verification code each time you sign in.`,
        });
      }
    } else {
      // Suspending or rejecting signs everyone at the institution out immediately.
      await db.query('UPDATE users SET token_version = token_version + 1 WHERE institution_id = $1', [id]);
    }
    res.locals.auditAction = `institution.${decision}`;
    res.locals.auditDetails = { institution_id: id };
    return res.json({ message: `${rows[0].name}: ${status}.` });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
