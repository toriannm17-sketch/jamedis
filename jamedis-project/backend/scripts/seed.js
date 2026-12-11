// Demo data. Run after the schema:  npm run db:seed   (npm run db:setup does both).
// Every demo staff account uses the password below. The demo patient portal account uses it too.
const db = require('../db');
const totp = require('../lib/totp');
const { hashPassword, newJamedisId, newClaimCode, sha256, normalizeCode, encryptSecret, newRecoveryCode } = require('../lib/security');
const { capabilitiesFor } = require('../lib/format');

const PASSWORD = 'Password123';

(async () => {
  const { rows: existing } = await db.query('SELECT count(*)::int AS n FROM institutions');
  if (existing[0].n > 0) {
    console.error('[seed] The database already has data. Run `npm run db:setup` to rebuild it from scratch.');
    process.exit(1);
  }
  const hash = await hashPassword(PASSWORD);
  const q = async (sql, params) => (await db.query(sql, params)).rows[0];

  const inst = async (name, type, address, phone, status = 'approved', caps = capabilitiesFor(type)) =>
    (await q(
      `INSERT INTO institutions (name, type, address, contact_number, contact_email, status, capabilities, approved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now()) RETURNING id`,
      [name, type, address, phone, `info@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`, status, caps]
    )).id;

  const ops = await inst('JAMEDIS Operations', 'other', 'Kingston', '876-000-0000', 'approved', ['platform_admin']);
  const kph = await inst('Kingston Public Hospital', 'hospital', 'North Street, Kingston', '876-922-0210');
  const clinic = await inst('Spanish Town Health Centre', 'clinic', 'Burke Road, Spanish Town', '876-984-2000');
  const pharmacy = await inst('Spanish Town Pharmacy', 'pharmacy', 'Young Street, Spanish Town', '876-984-1100');

  const user = async (institution, role, email, first, last, extra = {}) =>
    (await q(
      `INSERT INTO users (institution_id, role, email, password_hash, first_name, last_name, license_number, is_institution_admin)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [institution, role, email, hash, first, last, extra.license || null, Boolean(extra.admin)]
    )).id;

  await user(ops, 'superadmin', 'superadmin@jamedis.com', 'Platform', 'Operator');
  const admin = await user(kph, 'admin', 'admin@jamedis.com', 'Marcia', 'Campbell');
  const doctor = await user(kph, 'doctor', 'doctor@jamedis.com', 'Andre', 'Brown', { license: 'MDC-10234' });
  const nurse = await user(clinic, 'nurse', 'nurse@jamedis.com', 'Shanice', 'Williams');
  await user(clinic, 'doctor', 'doctor2@jamedis.com', 'Kemar', 'Reid', { license: 'MDC-20871' });
  const pharmacist = await user(pharmacy, 'pharmacist', 'pharmacist@jamedis.com', 'Dana', 'Francis', { license: 'PCJ-5521', admin: true });
  void admin; void nurse;

  const patient = async (first, last, dob, trn, institutionId, userId, phone, email) => {
    const p = await q(
      `INSERT INTO patients (jamedis_id, trn, first_name, last_name, date_of_birth, phone, email, is_photo_verified,
                             consent_given, consent_at, registered_by_institution_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, TRUE, now(), $8) RETURNING id, jamedis_id`,
      [newJamedisId(), trn, first, last, dob, phone, email, institutionId]
    );
    await db.query(
      `INSERT INTO patient_institution_access (patient_id, institution_id, checked_in_by_user_id, scope, verification_method)
       VALUES ($1, $2, $3, 'clinical', 'photo_id_registration')`,
      [p.id, institutionId, userId]
    );
    await db.query(
      `INSERT INTO patient_identity_verifications (patient_id, institution_id, verified_by_user_id, id_type, id_last4)
       VALUES ($1, $2, $3, 'national_id', '1234')`,
      [p.id, institutionId, userId]
    );
    return p;
  };

  const jerome = await patient('Jerome', 'Thompson', '1988-03-14', '123456789', kph, doctor, '876-555-0142', 'jerome.thompson@example.com');
  const keisha = await patient('Keisha', 'Reid', '1995-11-02', '234567891', kph, doctor, '876-555-0177', 'keisha.reid@example.com');
  await patient('Winston', 'Clarke', '1962-07-29', '345678912', kph, doctor, '876-555-0190', null);

  // Jerome has a portal account with an authenticator app already set up (so you can demo patient 2FA).
  const secret = totp.newSecret();
  const acc = await q(
    `INSERT INTO patient_accounts (patient_id, email, password_hash, status, totp_secret_enc, totp_enabled)
     VALUES ($1, 'jerome.thompson@example.com', $2, 'active', $3, TRUE) RETURNING id`,
    [jerome.id, hash, encryptSecret(secret)]
  );
  const recovery = Array.from({ length: 3 }, newRecoveryCode);
  for (const c of recovery) {
    await db.query('INSERT INTO patient_recovery_codes (account_id, code_hash) VALUES ($1, $2)', [acc.id, sha256(normalizeCode(c))]);
  }

  // Keisha has no portal account yet: give her a claim code so you can demo "Create your patient account".
  const claim = newClaimCode();
  await db.query(
    `INSERT INTO patient_claim_codes (patient_id, code_hash, institution_id, created_by_user_id, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '30 days')`,
    [keisha.id, sha256(normalizeCode(claim)), kph, doctor]
  );

  await db.query(
    `INSERT INTO health_records (patient_id, category, title, detail, recorded_by_user_id, institution_id, shared_with_patient)
     VALUES ($1, 'allergy', 'Penicillin', 'Rash', $2, $3, TRUE), ($1, 'condition', 'Hypertension', NULL, $2, $3, TRUE)`,
    [jerome.id, doctor, kph]
  );
  await db.query(
    `INSERT INTO clinical_notes (patient_id, author_id, institution_id, is_critical_illness, summary_for_nurses, full_medical_notes)
     VALUES ($1, $2, $3, FALSE, 'Monitor blood pressure each visit.', 'BP 150/95 on review. Started amlodipine.')`,
    [jerome.id, doctor, kph]
  );
  await db.query(
    `INSERT INTO prescriptions (patient_id, doctor_id, institution_id, medication_name, dosage, instructions, quantity, refills_allowed, valid_until, shared_with_patient)
     VALUES ($1, $2, $3, 'Amlodipine', '5 mg once daily', 'Take in the morning', 30, 2, CURRENT_DATE + 180, TRUE),
            ($1, $2, $3, 'Metformin', '500 mg twice daily', 'With meals', 60, 1, CURRENT_DATE + 180, FALSE)`,
    [jerome.id, doctor, kph]
  );

  console.log('\n[seed] Demo data created.\n');
  console.log('Staff sign-in (password for all: ' + PASSWORD + ')  -> the email code is printed in the API terminal when MAIL_MODE=console');
  console.log('  superadmin@jamedis.com   platform operator (approves institutions)');
  console.log('  admin@jamedis.com        Kingston Public Hospital administrator');
  console.log('  doctor@jamedis.com       Kingston Public Hospital doctor');
  console.log('  nurse@jamedis.com        Spanish Town Health Centre nurse');
  console.log('  pharmacist@jamedis.com   Spanish Town Pharmacy pharmacist (also pharmacy administrator)');
  console.log('\nPatient portal demo (password: ' + PASSWORD + ')');
  console.log('  jerome.thompson@example.com   JAMEDIS ID ' + jerome.jamedis_id);
  console.log('  Add this key to Authy / Google Authenticator (manual entry, time-based): ' + secret);
  console.log('  Recovery codes: ' + recovery.join('  '));
  console.log('\nCreate-account demo:  JAMEDIS ID ' + keisha.jamedis_id + '   claim code ' + claim + '   (Keisha Reid)');
  console.log('');
  await db.pool.end();
})().catch((err) => {
  console.error('[seed] Failed:', err);
  process.exit(1);
});
