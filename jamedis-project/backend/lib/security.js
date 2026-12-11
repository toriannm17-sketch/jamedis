const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cfg = require('./config');

/* ------------------------------ Passwords -------------------------------- */
const hashPassword = (plain) => bcrypt.hash(plain, cfg.bcryptRounds);
const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);
// Used so that "unknown email" takes as long as "wrong password" (no user enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(12).toString('hex'), cfg.bcryptRounds);

// At least 8 characters with a letter and a number.
const passwordProblem = (pw) => {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 128) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain at least one letter and one number.';
  return null;
};

/* ------------------------------ Hash helpers ------------------------------ */
const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/* ------------------------------ Random codes ------------------------------ */
// Crockford base32: no I, L, O, U, so codes are easy to read out over the counter.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const randomChars = (n) => Array.from({ length: n }, () => ALPHABET[crypto.randomInt(32)]).join('');

const newJamedisId = () => `JM-${randomChars(4)}-${randomChars(4)}`;
const newClaimCode = () => `${randomChars(5)}-${randomChars(5)}`;
const newRecoveryCode = () => `${randomChars(5)}-${randomChars(5)}`;
const newNumericCode = () => crypto.randomInt(0, 1000000).toString().padStart(6, '0');

// Makes "o"/"O" -> 0 and "i"/"l" -> 1, strips dashes and spaces, upper-cases.
const normalizeCode = (value) =>
  String(value || '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');

/* --------------------- Encryption of TOTP secrets (AES-GCM) --------------------- */
const encryptSecret = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cfg.encKey, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
};

const decryptSecret = (stored) => {
  const [version, iv, tag, data] = String(stored).split(':');
  if (version !== 'v1') throw new Error('Unknown secret format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', cfg.encKey, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
};

/* ---------------------------------- JWT ----------------------------------- */
// `aud` keeps token types apart: a staff token can never be used as a patient token, etc.
const signToken = (payload, aud, expiresIn) =>
  jwt.sign(payload, cfg.jwtSecret, { algorithm: 'HS256', audience: aud, issuer: 'jamedis', expiresIn });

const verifyToken = (token, aud) =>
  jwt.verify(token, cfg.jwtSecret, { algorithms: ['HS256'], audience: aud, issuer: 'jamedis' });

/* ------------------------------- Masking ---------------------------------- */
const maskEmail = (email) => {
  if (!email) return null;
  const [name, domain] = String(email).split('@');
  return `${name[0]}${'•'.repeat(Math.max(name.length - 1, 2))}@${domain}`;
};
const maskPhone = (phone) => {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  return digits.length < 4 ? '••••' : `•••-•••-••${digits.slice(-2)}`;
};
const maskTrn = (trn) => (trn ? `******${String(trn).slice(-3)}` : null);

module.exports = {
  hashPassword, verifyPassword, DUMMY_HASH, passwordProblem,
  sha256, safeEqual,
  newJamedisId, newClaimCode, newRecoveryCode, newNumericCode, normalizeCode,
  encryptSecret, decryptSecret,
  signToken, verifyToken,
  maskEmail, maskPhone, maskTrn,
};
