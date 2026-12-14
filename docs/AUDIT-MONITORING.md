# JAMEDIS Database Audit Monitoring

Maintainer: Verton Douglas  
Responsibility: Database Auditing and Security Monitoring

## 1. Overview

JAMEDIS records system activity in the PostgreSQL audit_logs table. The database monitoring scripts support the identification of suspicious authentication activity, unauthorised access attempts, unusual patient searches and emergency access requiring administrative review.

The monitoring process supports accountability, confidentiality and database integrity without modifying patient records.

## 2. Monitoring Files

The following scripts are located in jamedis-project/backend/monitoring:

- audit-monitoring.sql: Reviews authentication activity, access denials, patient verification failures and emergency access.
- audit-integrity-check.sql: Verifies audit protection triggers, account permissions, TLS encryption and recent audit activity.
- grant-monitor-role.sql: Configures read-only permissions for the dedicated monitoring account.

## 3. Restricted Monitoring Account

Routine monitoring must be performed using a restricted database account instead of the PostgreSQL database owner.

An authorised database administrator should:

1. Sign in to the Aiven console.
2. Open the JAMEDIS PostgreSQL service.
3. Navigate to the database users section.
4. Create a dedicated account named monitor_user.
5. Connect to the authorised JAMEDIS database using the database owner account.
6. Execute grant-monitor-role.sql.
7. Confirm that the monitoring account has SELECT access to audit_logs and patient_institution_access.
8. Confirm that the account cannot insert, update, delete or truncate records.
9. Check inherited roles and effective privileges to ensure the account has no unnecessary access.

Database credentials must be stored securely and must never be committed to GitHub.

## 4. Secure Database Connection

Connect to the authorised PostgreSQL test database using pgAdmin.

Use the host, port, database name and monitoring account credentials supplied by Aiven.

Download the Aiven CA certificate and configure it as the root certificate in the pgAdmin SSL connection settings.

Set SSL mode to verify-full to validate the server certificate and hostname.

Open the Query Tool and execute the monitoring scripts one query at a time.

## 5. Monitoring Checks

| Monitoring Check | Starting Threshold | Recommended Response |
| --- | --- | --- |
| Failed authentication | Five failures from one IP within 15 minutes | Review authentication activity and confirm whether the attempts are legitimate. |
| Failed patient check-in codes | Five failed check-ins by one staff member within 10 minutes | Investigate possible code guessing and confirm the activity with the clinician. |
| Access denials | HTTP 401, 403, 423 or recorded 429 responses | Review account permissions, lockouts and suspicious access attempts. |
| Excessive patient searches | Thirty searches by one staff member within 10 minutes | Confirm whether the searches are consistent with assigned clinical duties. |
| Emergency or override access | Any access record requiring review | The authorised administrator should verify the reason and legitimacy of the access. |
| Unusual patient record access | Fifty distinct patients within 10 minutes | Review as a supplementary, low-priority indicator. |
| Server errors | HTTP status code 500 or higher | Investigate backend logs and service availability. |
| Audit inactivity | Unexpected absence of events during working hours | Investigate application activity and possible logging failures. |

These thresholds are starting points for manual review, not automatic alerts.

Shared IP addresses and legitimate clinical activity can cause false positives. Do not suspend an account solely because a query returns a result.

## 6. Audit Integrity Verification

The audit integrity script verifies the following:

- trg_audit_logs_no_change is present and enabled.
- trg_audit_logs_no_truncate is present and enabled.
- The monitoring account has read-only permissions.
- The current database connection uses TLS encryption.
- Audit records are being received.
- Audit table storage growth is monitored.

Trigger modes O and A indicate that the triggers are enabled for normal operations. Disabled, replica-only or missing triggers require investigation.

The privilege checks must be executed using the restricted monitoring account. Running them using the database owner may produce results that do not represent the monitoring account's actual permissions.

Table owners can change trigger protections, so trigger checks alone do not prove that audit records are tamper-proof.

The TLS query checks only the current database connection. It does not independently verify browser encryption or every backend connection.

## 7. Monitoring Limitations

Requests blocked by the global rate limiter before the audit middleware are not recorded in the audit_logs table.

Hosting or infrastructure logs should therefore be reviewed when investigating excessive traffic or suspected denial-of-service activity.

The monitoring scripts provide manual detection and investigation support. They do not automatically send alerts or suspend accounts.

## 8. Monitoring Schedule and Responsibility

| Activity | Frequency | Responsible Person |
| --- | --- | --- |
| Routine audit review | Weekly during prototype development | Database monitoring lead |
| Security monitoring during active operation | Daily | Authorised monitoring personnel |
| Short-window detection checks | Frequently during active operation | Authorised monitoring personnel |
| Emergency access review | Daily and following flagged activity | Institution administrator |
| Audit integrity verification | Weekly and after database changes | Database administrator |
| Security incident investigation | Following detection or notification | Database monitoring lead and project team |
| Audit storage review | Monthly | Database administrator |

Verton Douglas is responsible for coordinating database audit monitoring and security verification during the capstone development phase.

Suspected security incidents should be reported to the responsible administrator and project team.

## 9. Audit Log Retention

The audit_logs table is append-only and will continue to grow as system activity increases.

The appropriate retention period must be determined with the project supervisor and relevant data protection requirements.

Removing historical audit records would require an authorised retention procedure and deliberate changes to the existing protection mechanisms.

Routine monitoring personnel must not modify or delete audit records.

## 10. Security Testing Checklist

Testing must be conducted using fictional patient information and authorised test accounts.

Use a disposable demo account when testing failed authentication. Five incorrect passwords are expected to lock the account for 15 minutes. Sign-in attempts are also limited to 20 per 15 minutes.

- [ ] Confirm successful authentication events are logged.
- [ ] Generate five failed authentication events within 15 minutes.
- [ ] Confirm repeated failed authentication is detected.
- [ ] Generate failed patient check-in events.
- [ ] Confirm failed patient verification is detected.
- [ ] Attempt unauthorised patient record access.
- [ ] Confirm access denials are recorded.
- [ ] Test emergency or override access using fictional data.
- [ ] Confirm flagged access appears in the review queue.
- [ ] Confirm both audit protection triggers are enabled.
- [ ] Confirm monitoring account read permissions.
- [ ] Confirm monitoring account modification permissions are denied.
- [ ] Confirm TLS encryption is enabled.
- [ ] Confirm recent audit activity is displayed.
- [ ] Confirm audit storage size is displayed.

Actual test results must be recorded before marking any test as passed.

Testing status: Pending database verification.

## 11. Incident Handling

When suspicious activity is identified:

1. Record the date, time and relevant audit event ID.
2. Review the surrounding activity.
3. Confirm whether the activity is legitimate.
4. Notify the responsible administrator.
5. Preserve relevant evidence securely.
6. Document the investigation and corrective actions.

Do not upload patient information, database credentials, IP addresses or raw audit exports to the public repository.

## 12. Future Improvements

Future improvements may include automated security notifications, centralised monitoring dashboards, independent audit log storage and an approved automated retention process.
