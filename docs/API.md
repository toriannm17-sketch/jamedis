# JAMEDIS API reference

Base URL: `http://localhost:5000` (frontend: `VITE_API_URL`). JSON in, JSON out. Errors are `{ "message": "..." }`.
Authenticated routes need `Authorization: Bearer <token>` (added automatically by `src/api.js`).

Legend: **Access** = who may call it. *Check-in* = the caller's institution must currently hold an active
check-in for that patient (`requireAccess`). Roles: `doctor, nurse, staff, pharmacist, admin` (or a user flagged institution admin), `superadmin`.

## Health
| Method + path | Access | Notes |
|---|---|---|
| GET `/api/health` | public | `{status:"ok"}` |

## Staff authentication (`/api/auth`)
| Method + path | Access | Body > Response |
|---|---|---|
| POST `/login` | public | `{email,password}` > `{requires_2fa,method:"email",masked_email,challenge_token}` (code emailed) |
| POST `/verify-2fa` | public | `{challenge_token,code}` > `{token,user}` |
| POST `/resend-2fa` | public | `{challenge_token}` > `{message}` (max 3 per 10 min) |
| POST `/signup` | public | `{first_name,last_name,email,password,role,institution_id,license_number?}` > 201 `{pending_approval:true}`. Account is inactive until an institution admin approves it. Pharmacists must give `license_number` |
| GET `/me` | staff | `{user}` |
| POST `/change-password` | staff | `{current_password,new_password}` > `{message,token}` (store the new token) |

`user` = `{id, institution_id, institution_name, institution_type, capabilities[], role, is_admin, is_superadmin, license_number, email, first_name, last_name, name}`

## Institutions
| Method + path | Access | Notes |
|---|---|---|
| GET `/api/institutions` | public | Approved institutions `[{id,name,type}]` (signup, referral picker) |
| POST `/api/institutions/register` | public (rate limited) | `{institution_name, registration_number, organisation_type, primary_doctor_name, contact_email, contact_phone, physical_address, password, license_number?}`. `organisation_type`: `Public Hospital`, `Private Hospital`, `Clinic`, `Private Practice`, `Specialist`, `Pharmacy`. Creates a **pending** institution + inactive first user |
| GET `/api/institutions/admin/list?status=pending` | superadmin | |
| POST `/api/institutions/admin/:id/approve` \| `reject` \| `suspend` | superadmin | Approve activates the applicant and emails them |

Example (register from the terminal, or wire your `RegisterInstitution.jsx` submit to it):
```bash
curl -X POST http://localhost:5000/api/institutions/register -H "Content-Type: application/json" -d '{
 "institution_name":"Portmore Pharmacy","registration_number":"MOH-PH-0042","organisation_type":"Pharmacy",
 "primary_doctor_name":"Dr. Tia Grant","contact_email":"tia@portmorepharmacy.example","contact_phone":"876-555-0101",
 "physical_address":"Portmore, St. Catherine","password":"Str0ngPass1","license_number":"PCJ-7788"}'
```

## Staff management (`/api/users`): institution admin only, own institution only
| Method + path | Body |
|---|---|
| GET `/` | |
| POST `/` | `{first_name,last_name,email,password,role,license_number?}` (role must suit the institution type) |
| PATCH `/:id` | `{role?,is_active?,license_number?}` (cannot change yourself; signs the user out everywhere) |
| POST `/:id/reset-password` | `{new_password}` |

## Patients (`/api/patients`)
| Method + path | Access | Notes |
|---|---|---|
| GET `/search?jamedis_id=` or `?last_name=&dob=YYYY-MM-DD[&first_name=]` | doctor, nurse, staff, pharmacist | **Only** `{results:[{id,first_name,last_name,masked_phone,masked_email,has_2fa,checked_in}]}` |
| POST `/check-in` | doctor, nurse, staff, pharmacist | `{patient_id, method:"totp", code}` or `{patient_id, method:"override", id_type, id_last4?, reason?}` > `{message, scope}`. 401/423 on a wrong or locked code; `can_override:true` if the patient has no authenticator |
| POST `/register` | doctor, nurse, staff, pharmacist | `{first_name,last_name,trn,dob,phone?,email?,address?,id_type,id_last4?,id_checked:true,consent:true}` > 201 `{patient,claim_code,claim_expires_in_days,scope}`. The claim code is returned **once** |
| GET `/` | doctor, nurse, staff (clinical institution) | Patients with an active **clinical** check-in |
| GET `/:id` | clinical roles, *check-in* | Full demographic record |
| PATCH `/:id` | clinical roles, *check-in* | `{first_name?,last_name?,date_of_birth?,profile_photo_url? (https),is_photo_verified?}` |
| GET `/:id/notes` | doctor, nurse, *check-in* | Nurses get `full_medical_notes: null` |
| POST `/:id/notes` | doctor, *check-in* | `{is_critical_illness,summary_for_nurses,full_medical_notes}` |
| GET `/:id/prescriptions` | doctor, nurse, *check-in* | |
| POST `/:id/prescriptions` | doctor, *check-in* | `{medication_name,dosage,instructions?,quantity?,refills_allowed?,shared_with_patient?}` (valid 180 days) |
| PATCH `/:id/prescriptions/:rxId` | doctor of the **prescribing institution** | `{shared_with_patient?,is_active?,dosage?+reason}` |
| GET/POST `/:id/health-records`, PATCH/DELETE `/:id/health-records/:recordId` | doctor (read: doctor, nurse), *check-in* | Allergies, immunizations, conditions. Delete only your own institution's entries |

## Pharmacy (`/api/pharmacy`): institutions with the `dispense` capability
| Method + path | Access | Notes |
|---|---|---|
| GET `/patients` | pharmacist, staff | Patients verified here (pharmacy scope, unexpired) |
| GET `/patients/:id` | pharmacist, staff, *pharmacy check-in* | `{patient, allergies, prescriptions[], access_expires_at}`. Each prescription has `fills_remaining`, `can_dispense`, `on_hold`, `open_query_id` |
| POST `/prescriptions/:rxId/dispense` | **licensed pharmacist** | `{note?}`. Refused if not verified, stopped, expired, no fills left, or a question is open |
| POST `/prescriptions/:rxId/queries` | pharmacist | `{subject,body}` > `{query_id}`; one open question per prescription |

## Prescription queries (`/api/queries`): doctor, nurse, pharmacist
| Method + path | Notes |
|---|---|
| GET `/` | Your institution's conversations (pharmacy side or prescriber side) |
| GET `/:id` | Thread, prescription, `can_reply`, `can_adjust` |
| POST `/:id/messages` | `{body}`. A prescriber reply sets `answered` (lifts the hold); a pharmacy follow-up sets `open` |
| POST `/:id/adjust` | doctor of the prescribing institution with the patient checked in: `{dosage,reason}` |
| PATCH `/:id` | `{status:"resolved"}` |

## Referrals (`/api/referrals`): doctor, nurse
| Method + path | Notes |
|---|---|
| GET `/` | Incoming and outgoing. Incoming TRN is masked |
| POST `/` | `{patient_id,to_institution_id,urgency,reason}`. Patient must be checked in at your institution |
| PATCH `/:id` | `{status,response_note?}`: incoming doctor `accepted/declined`, then `completed`; sender can `cancelled` a pending one. **Accepting does not open the record** |

## Patient portal (`/api/portal`)
| Method + path | Access | Notes |
|---|---|---|
| POST `/register` | public | `{jamedis_id,claim_code,email,password}` > `{setup_token,otpauth_uri,qr_data_url,manual_key}` |
| POST `/register/confirm` | public | `{setup_token,code}` > `{recovery_codes[]}` (shown once) |
| POST `/login` | public | `{email,password}` > `{requires_2fa,method:"totp",challenge_token}` |
| POST `/verify-2fa` | public | `{challenge_token, code}` or `{challenge_token, recovery_code}` > `{token,patient}` |
| GET `/summary` | patient | Shared allergies, immunizations, conditions, medications + `jamedis_id` |
| GET `/access` | patient | Institutions that can see the record now |
| POST `/access/:id/revoke` | patient | Removes that institution's access immediately |
| GET `/activity` | patient | Last 25 staff actions on this record |

## Dashboard and audit
| Method + path | Notes |
|---|---|
| GET `/api/dashboard/stats` | Cards depend on role/capabilities: `total_patients, checked_in_today, pending_referrals, critical_patients, active_prescriptions, open_queries, dispensed_today, total_users, inactive_users, checkins_to_review` |
| GET `/api/audit-logs?limit=&offset=` | `{logs,total,scope}`. Admins: whole institution (`scope:"institution"`); others: only their own actions (`"self"`) |

## Status codes you will see
`400` invalid input · `401` not signed in / wrong credentials / wrong code · `403` role or check-in missing · `404` not found ·
`409` conflict (duplicate, no fills, on hold) · `423` locked after too many failures · `429` rate limited.
