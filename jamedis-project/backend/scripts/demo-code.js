// DEV TOOL: prints the CURRENT 6-digit authenticator code for a demo patient, read straight from your own
// database. Use it when the phone app is not working during a demo. It needs your .env, so only you can run it.
//   npm run demo:code                          -> Jerome Thompson
//   npm run demo:code -- someone@example.com   -> another portal account
const db = require('../db');
const { authenticator } = require('otplib');
const { decryptSecret } = require('../lib/security');

(async () => {
  const email = process.argv[2] || 'jerome.thompson@example.com';
  const { rows } = await db.query(
    `SELECT email, totp_secret_enc FROM patient_accounts WHERE lower(email) = lower($1) AND totp_enabled`, [email]);
  if (!rows[0]) {
    console.error(`No active portal account with an authenticator for ${email}.`);
    process.exit(1);
  }
  const secret = decryptSecret(rows[0].totp_secret_enc);
  console.log(`\nAccount : ${rows[0].email}`);
  console.log(`Key     : ${secret}   (type this into your authenticator app if you want the phone to match)`);
  console.log(`Code now: ${authenticator.generate(secret)}   (changes every 30 seconds, works once)\n`);
  await db.pool.end();
})().catch((err) => { console.error(err.message); process.exit(1); });
