# JAMEDIS

A shared patient-record platform for Jamaican hospitals, clinics, pharmacies and patients.
React (Vite) + Tailwind frontend, Node/Express API, PostgreSQL on Aiven.

> Version 2 moved the database from MySQL to **PostgreSQL**, and added pharmacists, patient 2FA,
> verified check-in, staff email 2FA and pharmacist/prescriber messaging.
> Read `docs/SECURITY.md` for the design decisions and `docs/API.md` for every endpoint.

## What each kind of user can do

| User | Can do | Cannot do |
|---|---|---|
| **Doctor / nurse** | Search, verify and check in patients, open the full record of checked-in patients, write notes and prescriptions (doctors), refer patients, answer pharmacist questions | See any patient who is not checked in at their institution |
| **Pharmacist** | Verify a patient, view that patient's **prescriptions and allergies only**, dispense, contact the prescriber | See notes, history, TRN, or any patient who is not verified at their pharmacy. Access lapses after a few hours |
| **Institution admin** | Approve/deactivate staff, reset passwords, read the institution audit log | Read clinical records (unless they are also a doctor) |
| **Patient** | See what was shared with them, see who can open their record and remove access, see recent activity | Edit clinical data |
| **Platform operator** (`superadmin`) | Approve or suspend institutions | Anything clinical |

Dentists, X-ray / ultrasound centres and laboratories are **planned for next semester**. The database already has
the institution types and a `capabilities` list, so adding them later means new capability values, not a new schema.

## 1. One-time setup

### 1.1 Create the Aiven PostgreSQL service
1. Aiven console > your PostgreSQL service > **Overview** > *Connection information*.
2. Copy **Host, Port, User, Password, Database name**.
3. Click **CA certificate > Download** and save the file as `jamedis-project/backend/ca.pem`.
4. Make sure the service shows **Running** (a powered-off service refuses connections).

### 1.2 Clean up the repository (first time only)
Delete these leftovers; the new files replace them:
- `jamedis-project/frontend/pages/` (old copies that are outside `src`)
- `jamedis-project/frontend/src/components/Navbar` and `src/pages/Login` (files without `.jsx`)
- `jamedis-project/backend/temp`
- `jamedis-project/backend/package-lock.json` and `backend/node_modules` (they contain the old MySQL driver)

The old MySQL `schema.sql` is replaced by the PostgreSQL one in this folder (it stays in git history).

### 1.3 Backend
```bash
cd jamedis-project/backend
npm install
cp .env.example .env        # then edit .env (see below)
npm run db:setup            # creates the tables AND loads demo data. DROPS existing JAMEDIS tables!
npm run dev                 # API on http://localhost:5000
```
Edit `.env`: fill the five `DB_*` values from Aiven, then generate the two secrets:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # paste as JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # paste as TOTP_ENC_KEY
```
The API refuses to start if these are missing, and tells you why.

`npm run db:setup` prints the demo logins and the demo patient's authenticator key. **Copy that output.**

### 1.4 Frontend
```bash
cd jamedis-project/frontend
npm install
cp .env.example .env        # VITE_API_URL=http://localhost:5000
npm run dev                 # http://localhost:5173
```

## 2. How the frontend and backend talk to each other

```
Browser (React, :5173)  --HTTPS/JSON-->  Express API (:5000)  --SSL-->  Aiven PostgreSQL
```
1. **Address.** `src/api.js` builds one axios client with `baseURL = VITE_API_URL`. Every page imports that client; nothing else knows the address.
2. **CORS.** The API only answers browsers whose address is listed in `CLIENT_ORIGIN` (backend `.env`). If you open the site on another address or port you must add it there, otherwise the browser reports a "CORS error".
3. **Signing in.** Staff: `POST /api/auth/login` (password) then `POST /api/auth/verify-2fa` (emailed code) returns `{ token, user }`.
   Patients: `POST /api/portal/login` then `POST /api/portal/verify-2fa` (authenticator code) returns `{ token, patient }`.
   `App.jsx` saves it in `localStorage` (`jamedis_session` / `jamedis_patient_session`).
4. **Every later request** gets `Authorization: Bearer <token>` added automatically by the axios interceptor. The browser never sends a user id: the server reads the identity from the signed token and re-checks the database on each request.
5. **Reading:** a page calls `api.get('/api/...')` in `useEffect` and stores `data` in state.
   **Writing:** a form calls `api.post/patch/delete(...)` and, on success, reloads the data or navigates. Errors come back as `{ message }` and `getErrorMessage()` shows them.
6. **Expired or revoked session:** the API answers `401`; the interceptor clears the session and sends the user to the login page.
7. **Auditing:** the API writes an audit row for every request. The frontend does nothing for this.

To add a new feature: (1) write the route in `backend/routes/`, (2) protect it with `requireStaff` + `requireRole`/`requireAccess`, (3) call it with `api.get/post` from a page, (4) add the page to `App.jsx` and `navLinks.js`.

## 3. Try it (demo script)

All demo staff passwords are `Password123`. The **email code is printed in the API terminal** (`MAIL_MODE=console`).

1. **Doctor** `doctor@jamedis.com`: sign in, enter the code. Open *Patients*: only patients checked in at Kingston Public Hospital appear.
2. **Verify a new patient** as `nurse@jamedis.com` (Spanish Town Health Centre): *Verify / check in* > search `Thompson` + DOB `1988-03-14`. You see the **name and masked phone/email only**. Click *Verify patient*, tick the photo-ID box, enter the **6-digit code from the demo patient's authenticator app** (set it up with the key printed by the seed). The record opens only after that.
3. **Pharmacist** `pharmacist@jamedis.com`: verify the same patient the same way. You see allergies and prescriptions only. *Contact prescriber* on Amlodipine: dispensing goes on hold.
4. **Doctor** > *Prescription queries*: open the question, adjust the dosage with a reason, reply. The pharmacist's hold lifts and they can **Dispense**.
5. **Patient portal** `/portal/login` as `jerome.thompson@example.com`: password, then authenticator code. See *Who can see my record* and remove an institution's access. The institution loses the record immediately.
6. **New patient:** *Verify / check in* > *Register a new patient* > prints a JAMEDIS ID + claim code. Then `/portal/register` to create the patient account and link the authenticator app. (The seed also prints a ready claim code for Keisha Reid.)
7. **Institution approval:** register an institution with `POST /api/institutions/register` (see `docs/API.md`), then sign in as `superadmin@jamedis.com` > *Institution approvals*.

## 4. Deploying later
- Backend: set the same variables on your host, `NODE_ENV=production`, `TRUST_PROXY=1`, `MAIL_MODE=smtp` with real SMTP settings, and put the deployed site address in `CLIENT_ORIGIN`.
- Frontend: set `VITE_API_URL` to the deployed API address **before** `npm run build`.
- Never commit `.env` or `ca.pem` (`.gitignore` already blocks them).

## 5. Troubleshooting
| Symptom | Cause / fix |
|---|---|
| `Aiven CA certificate not found` | Save the CA as `backend/ca.pem` |
| `self-signed certificate in certificate chain` | Wrong or old `ca.pem`: download it again from the same service |
| `password authentication failed` / `ECONNREFUSED` / timeout | Check `DB_*` values; service must be running; the Aiven *allowed IP addresses* list must include yours |
| `JWT_SECRET is missing` | Generate the two secrets (1.3) |
| Browser: *CORS error* | Add the exact frontend address to `CLIENT_ORIGIN` and restart the API |
| `Cannot reach the server` in the UI | API is not running, or `VITE_API_URL` is wrong. Restart `npm run dev` after editing `.env` |
| Email code never arrives | In `console` mode it is printed in the API terminal |
| Patient code `already used` | Each authenticator code works once. Wait for the next one |
| Everyone suddenly signed out | You changed a password, role or status (this signs the user out everywhere) |


## Database Auditing and Security Monitoring

JAMEDIS includes database audit monitoring and security
verification procedures to support accountability, detect
suspicious activity and protect sensitive patient information.

The monitoring resources include:

- Failed authentication and patient check-in monitoring.
- Unauthorized access and account lockout monitoring.
- Suspicious patient search activity.
- Emergency and override access review.
- Audit log integrity and database permission checks.
- SSL/TLS connection verification.
- Restricted monitoring account configuration.

For configuration instructions, monitoring procedures,
testing requirements and incident response guidance, see
the [Audit Monitoring Documentation](docs/AUDIT-MONITORING.md).
