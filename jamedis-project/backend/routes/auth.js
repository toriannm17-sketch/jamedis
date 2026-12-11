const express = require('express');
const db = require('../db');
const cfg = require('../lib/config');
const {
  hashPassword, verifyPassword, DUMMY_HASH, passwordProblem, sha256, safeEqual,
  newNumericCode, signToken, verifyToken, maskEmail,
} = require('../lib/security');
const { sendMail } = require('../lib/mailer');
const { formatUser, rolesFor } = require('../lib/format');
const { requireStaff } = require('../middleware/auth');
const { authLimiter, publicFormLimiter } = require('../lib/limits');

const router = express.Router();

const MAX_PASSWORD_FAILURES = 5;
const MAX_OTP_ATTEMPTS = 5;
const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 190;

// Creates a new email code for the user (replacing any older unused one) and emails it.
async function issueEmailOtp(user) {
  const code = newNumericCode();
  await db.query('UPDATE staff_login_otps SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL', [user.id]);
  await db.query(
    `INSERT INTO staff_login_otps (user_id, code_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [user.id, sha256(`${user.id}:${code}`), cfg.otpTtlMinutes]
  );
  await sendMail({
    to: user.email,
    subject: 'Your JAMEDIS verification code',
    text:
      `Hello ${user.first_name},\n\nYour JAMEDIS sign-in code is: ${code}\n\n` +
      `It expires in ${cfg.otpTtlMinutes} minutes. If you did not try to sign in, tell your administrator.`,
  });
}

/* ------------------------- Step 1: email + password ------------------------- */
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!isEmail(email) || typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const { rows } = await db.query(
      `SELECT u.*, i.status AS institution_status
         FROM users u JOIN institutions i ON i.id = u.institution_id
        WHERE lower(u.email) = lower($1)`,
      [email.trim()]
    );
    const user = rows[0];
    if (user) {
      res.locals.auditUserId = user.id;
      res.locals.auditInstitutionId = user.institution_id;
    }

    if (user && user.locked_until && new Date(user.locked_until) > new Date()) {
      res.locals.auditAction = 'auth.login_locked';
      return res.status(423).json({ message: 'Too many failed attempts. Try again in 15 minutes.' });
    }

    // Always run bcrypt, even for unknown emails, so timing does not reveal which emails exist.
    const passwordOk = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !passwordOk) {
      if (user) {
        await db.query(
          `UPDATE users
              SET failed_login_count = failed_login_count + 1,
                  locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN now() + interval '15 minutes' ELSE locked_until END
            WHERE id = $1`,
          [user.id, MAX_PASSWORD_FAILURES]
        );
      }
      res.locals.auditAction = 'auth.login_failed';
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    if (!user.is_active) {
      res.locals.auditAction = 'auth.login_blocked_inactive';
      return res.status(403).json({ message: 'Your account is awaiting approval or has been deactivated.' });
    }
    if (user.institution_status !== 'approved') {
      return res.status(403).json({ message: 'Your institution has not been approved yet.' });
    }

    await issueEmailOtp(user);
    res.locals.auditAction = 'auth.password_ok_code_sent';
    const challenge = signToken({ sub: user.id }, 'staff-2fa', `${cfg.otpTtlMinutes}m`);
    return res.json({
      requires_2fa: true,
      method: 'email',
      masked_email: maskEmail(user.email),
      challenge_token: challenge,
    });
  } catch (err) {
    return next(err);
  }
});

/* --------------------------- Step 2: email code ---------------------------- */
router.post('/verify-2fa', authLimiter, async (req, res, next) => {
  try {
    const { challenge_token, code } = req.body || {};
    let payload;
    try {
      payload = verifyToken(challenge_token, 'staff-2fa');
    } catch {
      return res.status(401).json({ message: 'This sign-in expired. Please start again.' });
    }
    res.locals.auditUserId = payload.sub;

    const { rows } = await db.query(
      `SELECT * FROM staff_login_otps
        WHERE user_id = $1 AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`,
      [payload.sub]
    );
    const otp = rows[0];
    if (!otp || new Date(otp.expires_at) < new Date()) {
      return res.status(401).json({ message: 'That code has expired. Request a new one.' });
    }
    if (otp.attempts >= MAX_OTP_ATTEMPTS) {
      return res.status(429).json({ message: 'Too many incorrect codes. Request a new code.' });
    }
    if (!safeEqual(sha256(`${payload.sub}:${String(code || '').trim()}`), otp.code_hash)) {
      await db.query('UPDATE staff_login_otps SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
      res.locals.auditAction = 'auth.2fa_failed';
      return res.status(401).json({ message: 'Incorrect code.' });
    }

    await db.query('UPDATE staff_login_otps SET consumed_at = now() WHERE id = $1', [otp.id]);

    const { rows: users } = await db.query(
      `SELECT u.id, u.institution_id, u.role, u.email, u.first_name, u.last_name, u.license_number,
              u.is_active, u.is_institution_admin, u.token_version,
              i.name AS institution_name, i.type AS institution_type, i.status AS institution_status, i.capabilities
         FROM users u JOIN institutions i ON i.id = u.institution_id WHERE u.id = $1`,
      [payload.sub]
    );
    const u = users[0];
    if (!u || !u.is_active || u.institution_status !== 'approved') {
      return res.status(403).json({ message: 'Your account is not active.' });
    }
    await db.query('UPDATE users SET last_login_at = now(), failed_login_count = 0, locked_until = NULL WHERE id = $1', [u.id]);

    res.locals.auditInstitutionId = u.institution_id;
    res.locals.auditAction = 'auth.login_success';
    const token = signToken({ sub: u.id, tv: u.token_version }, 'staff', '2h');
    return res.json({
      token,
      user: formatUser({ ...u, is_admin: u.role === 'admin' || u.is_institution_admin, is_superadmin: u.role === 'superadmin' }),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/resend-2fa', authLimiter, async (req, res, next) => {
  try {
    let payload;
    try {
      payload = verifyToken((req.body || {}).challenge_token, 'staff-2fa');
    } catch {
      return res.status(401).json({ message: 'This sign-in expired. Please start again.' });
    }
    res.locals.auditUserId = payload.sub;

    const { rows: recent } = await db.query(
      `SELECT count(*)::int AS n FROM staff_login_otps WHERE user_id = $1 AND created_at > now() - interval '10 minutes'`,
      [payload.sub]
    );
    if (recent[0].n >= 3) {
      return res.status(429).json({ message: 'Too many codes requested. Wait a few minutes and try again.' });
    }
    const { rows } = await db.query('SELECT id, email, first_name, is_active FROM users WHERE id = $1', [payload.sub]);
    if (!rows[0] || !rows[0].is_active) return res.status(403).json({ message: 'Your account is not active.' });

    await issueEmailOtp(rows[0]);
    return res.json({ message: 'A new code has been sent.' });
  } catch (err) {
    return next(err);
  }
});

/* ---------------------------------- Signup ---------------------------------- */
// Staff request an account at an approved institution. The account is INACTIVE until an
// administrator at that institution approves it (Users page).
router.post('/signup', publicFormLimiter, async (req, res, next) => {
  try {
    const { first_name, last_name, email, password, role, institution_id, license_number } = req.body || {};
    if (!first_name?.trim() || !last_name?.trim() || !isEmail(email) || !institution_id) {
      return res.status(400).json({ message: 'All fields are required.' });
    }
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ message: problem });

    const { rows: inst } = await db.query(
      `SELECT id, type, status FROM institutions
        WHERE id = $1 AND status = 'approved' AND NOT ('platform_admin' = ANY(capabilities))`,
      [institution_id]
    );
    if (!inst[0]) return res.status(400).json({ message: 'Selected institution does not exist.' });

    // Self-service signup can never create administrators.
    const allowed = rolesFor(inst[0].type).filter((r) => r !== 'admin');
    if (!allowed.includes(role)) {
      return res.status(400).json({ message: `Role must be one of: ${allowed.join(', ')}.` });
    }
    if (role === 'pharmacist' && !license_number?.trim()) {
      return res.status(400).json({ message: 'Pharmacists must provide their licence number.' });
    }

    await db.query(
      `INSERT INTO users (institution_id, role, email, password_hash, first_name, last_name, license_number, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE)`,
      [
        inst[0].id, role, email.trim().toLowerCase(), await hashPassword(password),
        first_name.trim(), last_name.trim(), license_number?.trim() || null,
      ]
    );
    return res.status(201).json({
      message: 'Account created. An administrator at your institution must approve it before you can sign in.',
      pending_approval: true,
    });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'An account with this email already exists.' });
    return next(err);
  }
});

/* ------------------------------ Signed-in actions ------------------------------ */
router.get('/me', requireStaff, (req, res) => res.json({ user: formatUser(req.user) }));

router.post('/change-password', requireStaff, authLimiter, async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body || {};
    const problem = passwordProblem(new_password);
    if (problem) return res.status(400).json({ message: problem });

    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!(await verifyPassword(String(current_password || ''), rows[0].password_hash))) {
      return res.status(400).json({ message: 'Your current password is incorrect.' });
    }
    // token_version + 1 signs out every other device; we hand this device a fresh token.
    const { rows: updated } = await db.query(
      `UPDATE users SET password_hash = $2, token_version = token_version + 1 WHERE id = $1 RETURNING token_version`,
      [req.user.id, await hashPassword(new_password)]
    );
    res.locals.auditAction = 'auth.password_changed';
    return res.json({
      message: 'Password updated. Other devices have been signed out.',
      token: signToken({ sub: req.user.id, tv: updated[0].token_version }, 'staff', '2h'),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
