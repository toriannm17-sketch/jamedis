require('dotenv').config();

const fail = (message) => {
  console.error(`\n[config] ${message}\n`);
  process.exit(1);
};

const jwtSecret = process.env.JWT_SECRET || '';
if (jwtSecret.length < 32) {
  fail(
    'JWT_SECRET is missing or too short (need 32+ characters). Generate one with:\n' +
      "  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
  );
}

const keyHex = process.env.TOTP_ENC_KEY || '';
if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) {
  fail(
    'TOTP_ENC_KEY must be 64 hex characters (32 bytes). Generate one with:\n' +
      "  node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
  );
}

const int = (name, fallback) => {
  const n = parseInt(process.env[name], 10);
  return Number.isFinite(n) ? n : fallback;
};

module.exports = Object.freeze({
  port: int('PORT', 5000),
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  jwtSecret,
  encKey: Buffer.from(keyHex, 'hex'),
  mailMode: (process.env.MAIL_MODE || 'console').toLowerCase(),
  mailFrom: process.env.MAIL_FROM || 'JAMEDIS <no-reply@jamedis.example>',
  otpTtlMinutes: int('OTP_TTL_MINUTES', 10),
  pharmacyAccessHours: int('PHARMACY_ACCESS_HOURS', 12),
  overrideAccessHours: int('OVERRIDE_ACCESS_HOURS', 24),
  clinicalAccessDays: int('CLINICAL_ACCESS_DAYS', 0),
  bcryptRounds: int('BCRYPT_ROUNDS', 12),
  trustProxy: int('TRUST_PROXY', 0),
  isProd: process.env.NODE_ENV === 'production',
});
