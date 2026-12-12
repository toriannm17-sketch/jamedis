# Audit monitoring

JAMEDIS already records activity in the `audit_logs` table. The monitoring scripts provide a way to review that activity without changing patient records or the existing database schema.

## Running the checks

Connect to the authorised PostgreSQL test database using pgAdmin or another PostgreSQL client. Open the Query Tool and run the scripts in `backend/monitoring` one query at a time. Use a restricted monitoring account rather than the database administrator account for routine checks.

## Reviewing activity

| Check | Starting threshold | Response |
| --- | --- | --- |
| Failed authentication | 5 failures from one IP in 15 minutes | Review login activity and confirm whether the attempts are legitimate. |
| Access denied | HTTP 401 or 403 | Review repeated denials and check the user's access permissions. |
| Unusual record access | 50 distinct patients in 10 minutes | Confirm whether the access is consistent with the staff member's duties. |
| Server errors | HTTP 500 or higher | Review backend logs and service availability. |

These thresholds are starting points for manual review, not automatic alerts. Shared IP addresses and legitimate clinical activity can cause false positives. Do not suspend an account solely because a query returns a result.

## Audit integrity

The integrity script checks for `trg_audit_logs_no_change` and `trg_audit_logs_no_truncate`. Both should be enabled for normal operations (mode O or A). A monitoring account should have read access but no insert, update, delete or truncate permissions. Table owners can change trigger protections, so trigger checks alone do not prove that audit records are tamper-proof.

The TLS query should return `ssl = true`. It checks the current database connection, not the browser or every backend connection.

## Test checklist

Use fictional patient data in the test environment. Record actual results before marking a test as passed.

- [ ] Generate failed login events and confirm that they appear in the audit log.
- [ ] Generate five failed authentication events within 15 minutes and check the monitoring query.
- [ ] Attempt a patient record request without the required access and confirm that it is denied and logged.
- [ ] Confirm that both audit protection triggers are enabled.
- [ ] Verify that the monitoring account cannot modify or truncate audit records.
- [ ] Confirm TLS is enabled for the monitoring connection.

## Incident handling

Record the time, event ID and reason for investigating an event. Notify the responsible administrator, review the relevant logs and document any corrective action. Keep audit evidence in an access-controlled location. Do not upload patient information, database credentials, IP addresses or raw audit exports to the public repository.

The scripts support manual monitoring. Automated notifications and independent log storage are possible future improvements.
