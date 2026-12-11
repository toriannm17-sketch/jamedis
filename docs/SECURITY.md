# JAMEDIS security design

This document explains **why** the system works the way it does, answers the open design questions,
and lists what is built today versus what to do next. Health data is sensitive: the aim is that an
institution never sees a patient unless that patient (or an emergency rule) clearly opened the door,
and that every opening is recorded.

## 1. Decisions on your open questions

### 1.1 TRN or a unique registration number? Use both, for different jobs
- **TRN = an identity attribute, not a password.** It is printed on tax documents and known to employers, banks and relatives, so anyone who knows a name, DOB and TRN could pretend to be the patient. It stays in the record (unique, 9 digits) to stop duplicate patients and to match identity.
- **JAMEDIS ID = the patient's own registration number** (`JM-XXXX-XXXX`, random, no personal data inside). Patients carry it, give it at the counter, and see it in their portal. It identifies the record but is **not a secret** either.
- **The secret is the patient's authenticator code** (section 1.3). So the access key is "ID + a code only the patient can produce", never TRN alone.
- TRN is hidden in search results and in incoming referrals before check-in (`******789`).

### 1.2 Photo verification or ID? Both, at different moments
They answer different questions, so you do not need to pick one:
| | Question it answers | When | Where in JAMEDIS |
|---|---|---|---|
| **Government photo ID check (in person)** | "Is this really the person the record belongs to?" (**identity proofing**) | Once, at the first registration, and in emergencies | Registration form and override: staff tick that they compared face and ID. We store only the ID **type and last 4 characters**, never a scan (data minimisation). Sets `is_photo_verified` |
| **Authenticator code (2FA)** | "Is the person at the counter the one who controls this account **right now**?" (**authentication**) | Every check-in, every portal login | `patient_totp` check-in method |
Photo-only is weak (staff can be fooled, or in a hurry). A code-only approach is weak for the first visit
(anyone can set up an app for a stolen identity). Together they cover both. Photos on file also help staff, but
a photo is **not shown until the patient is verified** (it is a personal identifier too).

### 1.3 Authy or something else? Standard TOTP (works with Authy)
- Twilio has been retiring its **Authy API** in favour of Twilio Verify, so building the system on the Authy API is a project risk (check Twilio's current notice before relying on it). The **Authy app itself** is just an authenticator.
- JAMEDIS therefore implements the open standard **TOTP (RFC 6238)** with the `otplib` library: free, no vendor account, no SMS cost, works offline, and the patient can use **Authy, Google Authenticator, Microsoft Authenticator** or any other.
- Patient sees a QR code once (account creation), scans it, and enters a code to prove it works. Eight one-time **recovery codes** are shown once for a lost phone.
- Safeguards: the secret is stored **encrypted** (AES-256-GCM, key in `.env`); the same code cannot be used twice (replay protection); 5 wrong codes lock 2FA for 15 minutes; codes are accepted for ±30 seconds of clock drift.
- SMS is deliberately **not** used: it costs money, can be intercepted (SIM swapping) and fails without coverage.

### 1.4 When is the patient's 2FA used?
- **Every portal login:** yes (password, then authenticator code).
- **Every institution check-in:** yes. The patient reads the code from their phone to the staff member, who types it in. The server checks it against that patient's secret.
- **No phone available (fallbacks, all logged and time-limited):**
  - *Patient has no authenticator yet* (for example just registered): **photo-ID override**. Staff pick the ID type; access **expires automatically** (24 h by default) and is **flagged for administrator review**.
  - *Patient has an authenticator but cannot use it*: **emergency access**, doctors and nurses only, with a written reason (15+ characters); same expiry and review flag. This is the standard "break-glass" pattern.
  - The database itself refuses an override that has no reason, no expiry or no review flag (`chk_override_rules`).

### 1.5 Staff 2FA: email is fine for the demo; here is the upgrade path
- Built now: after the password, a **6-digit code is emailed** (10-minute expiry, 5 attempts, stored only as a hash). It is simple and needs no extra app.
- Weakness: if a staff mailbox is compromised, the second factor is too. Email also depends on delivery.
- **Recommended next step (next semester):** let staff use the same authenticator-app (TOTP) code path the patients already have (`lib/totp.js`), and keep email as the recovery option. It is a small change because the building blocks exist.
- In demo mode (`MAIL_MODE=console`) codes are printed in the API terminal. **Switch to `smtp` for any real use.**

### 1.6 "No institution sees a patient until checked in and verified"
- Before check-in the **only** thing an institution can do is **search**, and search is deliberately narrow:
  - requires the **JAMEDIS ID**, *or* **last name + exact date of birth** (no browsing, no partial-name harvesting);
  - returns only **name + masked phone/email** (`•••-•••-••42`, `j•••@mail.com`) and two flags: has 2FA / already checked in;
  - max 10 results, rate limited (20 per minute), and every search is audit logged.
- Everything else (`/patients/:id`, notes, prescriptions, health records, referral creation, pharmacy view) goes through one function, `requireAccess()`, which checks the `patient_institution_access` table for an **active, unexpired** row with the right **scope**. No row, no data, HTTP 403.
- **Scopes:** `clinical` (full record) and `pharmacy` (prescriptions + allergies only). Pharmacy access expires after 12 hours by default.
- **Referrals do not open records.** Accepting a referral only tells the receiving institution to expect the patient; they still have to verify the patient. (This stops two institutions "sharing" a patient by agreement, without the patient.)
- **Patient control:** the portal lists every institution with access and lets the patient **remove it instantly**, and shows recent activity on their record.

## 2. How pharmacists fit (requirement 1 and 5)
- Role `pharmacist` at an institution of type `pharmacy`. Capabilities: `check_in, view_prescriptions, dispense, message_prescriber`. They have no route to notes, history, referrals or the patient list.
- A pharmacist must have a **licence number** recorded, otherwise dispensing is refused.
- Dispensing: only for a verified patient, only for an active, in-date prescription with **fills remaining** (`1 + refills_allowed`), recorded in `prescription_dispenses` (who, where, when). The prescription row is locked during the check so two pharmacists cannot dispense the last fill twice.
- **Contacting the prescriber:** `prescription_queries` + `prescription_query_messages`. While a question is `open`, **dispensing is on hold**. The doctor can reply, or **adjust the dosage** from inside the conversation (the change is saved in `prescription_revisions` with a reason, and a system message tells the pharmacist). Either side can mark it resolved. A doctor only sees the patient's name if their institution currently has the patient checked in.

## 3. Defence in depth: what is built
| Layer | Control |
|---|---|
| Passwords | bcrypt (cost 12), min 8 chars with letter + number, 5 failures lock the account for 15 min, constant-time check even for unknown emails |
| Sessions | Signed JWT (2 h staff, 1 h patient), **different audience per token type**, and the database is re-checked on **every request**, so deactivating a user or suspending an institution works immediately. `token_version` signs a user out everywhere on password reset/role change |
| Authorisation | Role checks, institution capability checks, per-patient access check, administrators limited to their own institution |
| Least privilege | Nurses never receive `full_medical_notes` (removed in the SQL, not just hidden in the UI); admins are non-clinical unless they are also doctors; pharmacists get a minimal view |
| Audit | Every API call (including refused ones) is logged with user, institution, patient, IP, status. The table is **append-only** (trigger blocks UPDATE/DELETE/TRUNCATE). Bodies, codes and search terms are **never** logged |
| Abuse | `helmet` headers, CORS allow-list, rate limits (global, sign-in, search, check-in), 100 kB body limit |
| Data at rest/in transit | TLS to Aiven with certificate verification; TOTP secrets AES-GCM encrypted; recovery/claim/email codes stored as hashes |
| Account takeover | Portal accounts need a one-time **claim code** handed over by an institution after a photo-ID check. Knowing name + DOB + TRN is not enough |
| Errors | Generic messages to the client, details only in server logs; "unknown email" and "wrong password" look identical |

## 4. Known limits and next steps (be honest in your report)
1. **JWT in `localStorage`** can be read by injected script (XSS). Stronger: `httpOnly` + `SameSite` cookies with a CSRF token. Documented as future work.
2. **Row-Level Security in PostgreSQL** would make the database itself refuse cross-institution reads even if the API had a bug. Recommended next step: add RLS policies on the clinical tables keyed on a per-request setting.
3. **Email is not verified** at patient sign-up (the claim code is the proof). Add email verification before sending any sensitive notifications.
4. **Notes are shared across institutions** once a patient is checked in. A finer model would let each note choose its audience.
5. **Field-level encryption** for TRN and notes (so a database dump is unreadable) and a **key-rotation** plan.
6. **Backups, retention and breach procedure:** agree these with your supervisor. Jamaica's Data Protection Act (2020) applies to health data; have your institution confirm the obligations (consent, retention, breach notification) before any real patient data is used. This project should only use **fake data**.
7. Not yet built: staff TOTP, password-reset by email, patient-initiated "approve this check-in" push, document/image storage for the profile photo, dentist / imaging / laboratory institutions (next semester).
8. This code was syntax-checked but **not run against a live PostgreSQL** in the environment where it was written. Run the demo script in the README end-to-end and fix anything environment-specific.

## 5. Threats we considered
| Threat | Mitigation |
|---|---|
| Staff browses patients out of curiosity | No list or browse without check-in; check-in needs the patient's code; every access is audited and visible to the patient |
| Someone knows a patient's TRN/DOB | Not enough: needs the live authenticator code or an in-person photo-ID override that is time-limited, flagged and reviewed |
| Stolen staff password | Second factor by email; lockout; session invalidated on reset |
| Insider shares a stolen session | Short expiry, re-checked against the database each request |
| Pharmacy over-dispenses | Fill counter with row lock, licence check, hold while a query is open |
| Tampering with the audit trail | Append-only trigger, no foreign keys to rewrite |
| Brute-forcing 6-digit codes | 5 tries then lock (15 min), rate limits, single-use codes |
