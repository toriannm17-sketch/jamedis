const db = require('../db');
const totp = require('./totp');
const { decryptSecret } = require('./security');

const MAX_FAILURES = 5;

// Verifies a patient's authenticator code. Used by the portal login AND by institution check-in.
// Runs in its own transaction so failed attempts are always counted (and rate limited),
// and a code that was already accepted once cannot be replayed.
async function verifyPatientTotp(patientId, code) {
  return db.withTx(async (c) => {
    const { rows } = await c.query(
      `SELECT id, totp_secret_enc, last_totp_step, failed_2fa_count, twofa_locked_until
         FROM patient_accounts
        WHERE patient_id = $1 AND status = 'active' AND totp_enabled
        FOR UPDATE`,
      [patientId]
    );
    const acc = rows[0];
    if (!acc) return { ok: false, reason: 'no_2fa' };
    if (acc.twofa_locked_until && new Date(acc.twofa_locked_until) > new Date()) {
      return { ok: false, reason: 'locked' };
    }

    const step = totp.checkStep(code, decryptSecret(acc.totp_secret_enc));
    const replayed = step !== null && acc.last_totp_step !== null && step <= Number(acc.last_totp_step);

    if (step === null || replayed) {
      const failed = acc.failed_2fa_count + 1;
      await c.query(
        `UPDATE patient_accounts
            SET failed_2fa_count = $2,
                twofa_locked_until = CASE WHEN $2 >= ${MAX_FAILURES} THEN now() + interval '15 minutes' ELSE twofa_locked_until END
          WHERE id = $1`,
        [acc.id, failed]
      );
      return { ok: false, reason: replayed ? 'replayed' : 'invalid' };
    }

    await c.query(
      `UPDATE patient_accounts SET last_totp_step = $2, failed_2fa_count = 0, twofa_locked_until = NULL WHERE id = $1`,
      [acc.id, step]
    );
    return { ok: true, accountId: acc.id };
  });
}

const totpFailureResponse = (reason) => {
  if (reason === 'locked') return { status: 423, message: 'Too many incorrect codes. Try again in 15 minutes.' };
  if (reason === 'replayed') return { status: 401, message: 'That code was already used. Wait for the next code and try again.' };
  if (reason === 'no_2fa') return { status: 409, message: 'This patient has not set up their authenticator app yet.' };
  return { status: 401, message: 'Incorrect verification code.' };
};

module.exports = { verifyPatientTotp, totpFailureResponse };
