-- =============================================================================
-- JAMEDIS - PostgreSQL schema v2 (Aiven for PostgreSQL)
--
-- Foundation tables from v1 are kept (institutions, users, patients,
-- patient_institution_access, clinical_notes, prescriptions, audit_logs) with the
-- same core columns. New columns/tables only ADD to them.
--
-- WARNING: this script DROPS and recreates every JAMEDIS table.
-- Run it with:   cd jamedis-project/backend && npm run db:setup
-- (db:setup = this schema + demo data from scripts/seed.js)
--
-- Notes on conventions
--  * ENUMs from MySQL became TEXT + CHECK constraints (easier to extend next semester).
--  * Timestamps are TIMESTAMPTZ (stored in UTC).
--  * Passwords are bcrypt hashes. TOTP secrets are AES-256-GCM encrypted by the API.
-- =============================================================================

DROP TABLE IF EXISTS
  prescription_query_messages, prescription_queries, prescription_dispenses,
  prescription_revisions, referrals, health_records, clinical_notes, prescriptions,
  patient_recovery_codes, patient_claim_codes, patient_accounts,
  patient_identity_verifications, patient_institution_access,
  staff_login_otps, audit_logs, patients, users, institutions
CASCADE;
DROP FUNCTION IF EXISTS audit_logs_block_changes() CASCADE;

-- 1. Institutions ------------------------------------------------------------
-- `type` includes values reserved for semester 2 (dentist, radiology, laboratory,
-- specialist). `capabilities` decides what an institution may do, so adding a new
-- institution type later needs no schema change, only new capability values.
CREATE TABLE institutions (
  id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                 VARCHAR(150) NOT NULL,
  type                 TEXT NOT NULL DEFAULT 'other'
                       CHECK (type IN ('hospital','clinic','private','pharmacy','other',
                                       'specialist','dentist','radiology','laboratory')),
  address              VARCHAR(255),
  contact_number       VARCHAR(30),
  contact_email        VARCHAR(190),
  registration_number  VARCHAR(50),                       -- assigned by the Ministry of Health
  ownership            TEXT CHECK (ownership IN ('public','private')),
  primary_contact_name VARCHAR(150),
  status               TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','approved','rejected','suspended')),
  capabilities         TEXT[] NOT NULL DEFAULT '{}',
  approved_at          TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_institutions_reg_no ON institutions (registration_number)
  WHERE registration_number IS NOT NULL;

-- 2. Users (institution staff) -------------------------------------------------
CREATE TABLE users (
  id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institution_id       INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  role                 TEXT NOT NULL DEFAULT 'staff'
                       CHECK (role IN ('admin','doctor','nurse','staff','pharmacist','superadmin')),
  email                VARCHAR(190) NOT NULL,
  password_hash        VARCHAR(255) NOT NULL,
  first_name           VARCHAR(80) NOT NULL,
  last_name            VARCHAR(80) NOT NULL,
  license_number       VARCHAR(60),                       -- professional licence (required to dispense)
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,     -- FALSE = awaiting approval or deactivated
  is_institution_admin BOOLEAN NOT NULL DEFAULT FALSE,    -- lets a doctor/pharmacist also manage staff
  token_version        INTEGER NOT NULL DEFAULT 0,        -- bump to sign the user out everywhere
  failed_login_count   INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  last_login_at        TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_users_email ON users (lower(email));
CREATE INDEX idx_users_institution ON users (institution_id);

-- 3. Patients ------------------------------------------------------------------
-- jamedis_id is the patient's own unguessable registration number (shown in their
-- portal). TRN is kept for identity matching but is NOT used as a credential.
CREATE TABLE patients (
  id                           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  jamedis_id                   VARCHAR(14) NOT NULL UNIQUE,   -- e.g. JM-7K4Q-9XPD
  trn                          VARCHAR(9)  NOT NULL UNIQUE CHECK (trn ~ '^[0-9]{9}$'),
  first_name                   VARCHAR(80) NOT NULL,
  last_name                    VARCHAR(80) NOT NULL,
  date_of_birth                DATE NOT NULL,
  profile_photo_url            VARCHAR(500),
  is_photo_verified            BOOLEAN NOT NULL DEFAULT FALSE,
  phone                        VARCHAR(30),
  email                        VARCHAR(190),
  address                      VARCHAR(255),
  consent_given                BOOLEAN NOT NULL DEFAULT FALSE,
  consent_at                   TIMESTAMPTZ,
  registered_by_institution_id INTEGER REFERENCES institutions (id) ON DELETE SET NULL,
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_patients_lastname_dob ON patients (lower(last_name), date_of_birth);

-- 4. Patient <-> Institution access ----------------------------------------------
-- An institution can only read a patient while a row here is 'active' and not expired.
--   scope 'clinical' = full record; scope 'pharmacy' = prescriptions + allergies only.
-- Overrides (no patient code available) MUST carry a reason, expire, and be flagged
-- for review: this is enforced by the CHECK constraint below.
CREATE TABLE patient_institution_access (
  id                    INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id            INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE ON UPDATE CASCADE,
  institution_id        INTEGER NOT NULL REFERENCES institutions (id) ON DELETE CASCADE ON UPDATE CASCADE,
  checked_in_by_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  checked_in_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  scope                 TEXT NOT NULL DEFAULT 'clinical' CHECK (scope IN ('clinical','pharmacy')),
  status                TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  verification_method   TEXT NOT NULL
                        CHECK (verification_method IN ('patient_totp','photo_id_registration',
                                                       'photo_id_override','emergency')),
  expires_at            TIMESTAMPTZ,
  needs_review          BOOLEAN NOT NULL DEFAULT FALSE,
  override_reason       VARCHAR(500),
  revoked_at            TIMESTAMPTZ,
  revoked_by_patient    BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT uq_patient_institution UNIQUE (patient_id, institution_id),
  CONSTRAINT chk_override_rules CHECK (
    verification_method NOT IN ('photo_id_override','emergency')
    OR (override_reason IS NOT NULL AND needs_review AND expires_at IS NOT NULL)
  )
);
CREATE INDEX idx_pia_institution ON patient_institution_access (institution_id, status);
CREATE INDEX idx_pia_user ON patient_institution_access (checked_in_by_user_id);

-- 4b. Identity proofing log: who checked which kind of photo ID, and when.
-- We store the ID TYPE and last 4 characters only, never a scan of the document.
CREATE TABLE patient_identity_verifications (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id          INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
  institution_id      INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  verified_by_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  id_type             TEXT NOT NULL CHECK (id_type IN ('national_id','passport','drivers_licence','voters_id','other')),
  id_last4            VARCHAR(4),
  verified_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_idv_patient ON patient_identity_verifications (patient_id);

-- 4c. Patient portal accounts (password + authenticator-app 2FA) ---------------
CREATE TABLE patient_accounts (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id         INTEGER NOT NULL UNIQUE REFERENCES patients (id) ON DELETE CASCADE,
  email              VARCHAR(190) NOT NULL,
  password_hash      VARCHAR(255) NOT NULL,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','disabled')),
  totp_secret_enc    TEXT,                                -- AES-256-GCM encrypted by the API
  totp_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
  last_totp_step     BIGINT,                              -- blocks re-use of a code (replay)
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until       TIMESTAMPTZ,
  failed_2fa_count   INTEGER NOT NULL DEFAULT 0,
  twofa_locked_until TIMESTAMPTZ,
  last_login_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_patient_accounts_email ON patient_accounts (lower(email));

-- One-time claim code handed to the patient by the institution that verified their
-- photo ID. Without it nobody can open a portal account just by knowing a TRN + DOB.
CREATE TABLE patient_claim_codes (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id         INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
  code_hash          VARCHAR(64) NOT NULL,
  institution_id     INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  created_by_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  expires_at         TIMESTAMPTZ NOT NULL,
  used_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_claim_patient ON patient_claim_codes (patient_id);

CREATE TABLE patient_recovery_codes (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES patient_accounts (id) ON DELETE CASCADE,
  code_hash  VARCHAR(64) NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE INDEX idx_recovery_account ON patient_recovery_codes (account_id);

-- 4d. Staff email 2FA codes (hashed, short-lived, limited attempts) -------------
CREATE TABLE staff_login_otps (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash   VARCHAR(64) NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_otp_user ON staff_login_otps (user_id, created_at DESC);

-- 5. Clinical notes ------------------------------------------------------------
CREATE TABLE clinical_notes (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id          INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE ON UPDATE CASCADE,
  author_id           INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  institution_id      INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  is_critical_illness BOOLEAN NOT NULL DEFAULT FALSE,
  summary_for_nurses  TEXT,
  full_medical_notes  TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notes_patient ON clinical_notes (patient_id);

-- 6. Prescriptions -------------------------------------------------------------
CREATE TABLE prescriptions (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id          INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE ON UPDATE CASCADE,
  doctor_id           INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  institution_id      INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  medication_name     VARCHAR(150) NOT NULL,
  dosage              VARCHAR(100) NOT NULL,
  instructions        VARCHAR(255),
  quantity            INTEGER CHECK (quantity IS NULL OR quantity > 0),
  refills_allowed     INTEGER NOT NULL DEFAULT 0 CHECK (refills_allowed BETWEEN 0 AND 12),
  valid_until         DATE,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  shared_with_patient BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_rx_patient ON prescriptions (patient_id);
CREATE INDEX idx_rx_institution ON prescriptions (institution_id);

-- Every time a pharmacy hands over medication. Fills remaining = 1 + refills_allowed - count(rows).
CREATE TABLE prescription_dispenses (
  id                      INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prescription_id         INTEGER NOT NULL REFERENCES prescriptions (id) ON DELETE CASCADE,
  pharmacy_institution_id INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  pharmacist_user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  quantity_dispensed      INTEGER CHECK (quantity_dispensed IS NULL OR quantity_dispensed > 0),
  note                    VARCHAR(255),
  dispensed_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dispense_rx ON prescription_dispenses (prescription_id);
CREATE INDEX idx_dispense_pharmacy ON prescription_dispenses (pharmacy_institution_id, dispensed_at);

-- History of every change a prescriber makes after the prescription was written.
CREATE TABLE prescription_revisions (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prescription_id    INTEGER NOT NULL REFERENCES prescriptions (id) ON DELETE CASCADE,
  changed_by_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  old_dosage         VARCHAR(100) NOT NULL,
  new_dosage         VARCHAR(100) NOT NULL,
  reason             VARCHAR(500) NOT NULL,
  changed_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pharmacist <-> prescriber conversations about one prescription.
CREATE TABLE prescription_queries (
  id                      INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prescription_id         INTEGER NOT NULL REFERENCES prescriptions (id) ON DELETE CASCADE,
  patient_id              INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
  pharmacy_institution_id INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  opened_by_user_id       INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  prescriber_institution_id INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  prescriber_user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  subject                 VARCHAR(150) NOT NULL,
  status                  TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','resolved')),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at             TIMESTAMPTZ
);
CREATE INDEX idx_pq_pharmacy ON prescription_queries (pharmacy_institution_id, status);
CREATE INDEX idx_pq_prescriber ON prescription_queries (prescriber_institution_id, status);
CREATE INDEX idx_pq_rx ON prescription_queries (prescription_id);

CREATE TABLE prescription_query_messages (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  query_id       INTEGER NOT NULL REFERENCES prescription_queries (id) ON DELETE CASCADE,
  sender_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  body           TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  is_system      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pqm_query ON prescription_query_messages (query_id, created_at);

-- 7. Health summary (allergies, immunizations, conditions) ----------------------
CREATE TABLE health_records (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id          INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
  category            TEXT NOT NULL CHECK (category IN ('allergy','immunization','condition')),
  title               VARCHAR(150) NOT NULL,
  detail              VARCHAR(255),
  recorded_on         DATE,
  recorded_by_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  institution_id      INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  shared_with_patient BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_hr_patient ON health_records (patient_id, category);

-- 8. Referrals -------------------------------------------------------------------
-- Accepting a referral does NOT open the record. The receiving institution still has
-- to check the patient in (patient code) like any other institution.
CREATE TABLE referrals (
  id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_id           INTEGER NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
  from_institution_id  INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  to_institution_id    INTEGER NOT NULL REFERENCES institutions (id) ON DELETE RESTRICT,
  created_by_user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  urgency              TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine','urgent','emergency')),
  reason               TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','accepted','declined','completed','cancelled')),
  response_note        VARCHAR(500),
  responded_by_user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  responded_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_referral_different CHECK (from_institution_id <> to_institution_id)
);
CREATE INDEX idx_ref_to ON referrals (to_institution_id, status);
CREATE INDEX idx_ref_from ON referrals (from_institution_id);

-- 9. Audit logs ---------------------------------------------------------------------
-- Append-only: the trigger below rejects UPDATE, DELETE and TRUNCATE.
-- IDs are stored WITHOUT foreign keys on purpose, so deleting or changing a user can
-- never rewrite or block the history.
CREATE TABLE audit_logs (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id            INTEGER,
  institution_id     INTEGER,
  patient_account_id INTEGER,
  actor_type         TEXT NOT NULL DEFAULT 'staff' CHECK (actor_type IN ('staff','patient','anonymous','system')),
  action             VARCHAR(255) NOT NULL,
  patient_id         INTEGER,
  ip_address         VARCHAR(45),
  status_code        SMALLINT,
  details            JSONB,
  "timestamp"        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_timestamp ON audit_logs ("timestamp" DESC);
CREATE INDEX idx_audit_user ON audit_logs (user_id);
CREATE INDEX idx_audit_institution ON audit_logs (institution_id, "timestamp" DESC);
CREATE INDEX idx_audit_patient ON audit_logs (patient_id, "timestamp" DESC);

CREATE FUNCTION audit_logs_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_no_change
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_block_changes();

CREATE TRIGGER trg_audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_block_changes();
