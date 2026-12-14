-- JAMEDIS Database Audit Integrity Verification
-- Maintainer: Verton Douglas
-- Run using the restricted monitoring account.
-- Privilege results are not meaningful for least-privilege
-- verification when executed using the database owner.

-- 1. Verify expected audit protection triggers
SELECT t.name AS expected_trigger,
       COALESCE(p.tgenabled::text, 'MISSING') AS state,
       CASE
           WHEN p.tgenabled IN ('O', 'A') THEN 'PASS'
           ELSE 'FAIL'
       END AS result
FROM (
    VALUES
        ('trg_audit_logs_no_change'),
        ('trg_audit_logs_no_truncate')
) AS t(name)
LEFT JOIN pg_trigger p
    ON p.tgname = t.name
    AND p.tgrelid = 'audit_logs'::regclass;

-- O = enabled for normal operations
-- A = always enabled
-- D = disabled
-- R = replica only
-- MISSING = trigger does not exist

-- 2. Verify monitoring account permissions
SELECT current_user AS database_role,
       has_table_privilege(
           current_user, 'audit_logs', 'SELECT'
       ) AS can_read,
       has_table_privilege(
           current_user, 'audit_logs', 'INSERT'
       ) AS can_insert,
       has_table_privilege(
           current_user, 'audit_logs', 'UPDATE'
       ) AS can_update,
       has_table_privilege(
           current_user, 'audit_logs', 'DELETE'
       ) AS can_delete,
       has_table_privilege(
           current_user, 'audit_logs', 'TRUNCATE'
       ) AS can_truncate;

-- 3. Verify access to the emergency review queue
SELECT current_user AS database_role,
       has_table_privilege(
           current_user,
           'patient_institution_access',
           'SELECT'
       ) AS can_read_review_queue,
       has_table_privilege(
           current_user,
           'patient_institution_access',
           'UPDATE'
       ) AS can_modify_access;

-- 4. Identify audit table ownership
SELECT schemaname, tablename, tableowner
FROM pg_tables
WHERE tablename = 'audit_logs';

-- Table owners can change trigger protections.
-- Enabled triggers do not prove complete tamper-proofing.

-- 5. Verify TLS encryption
-- This result applies only to the database connection
-- executing this script, not every JAMEDIS connection.

SELECT ssl, version, cipher, bits,
       CASE
           WHEN ssl THEN 'PASS'
           ELSE 'FAIL'
       END AS result
FROM pg_stat_ssl
WHERE pid = pg_backend_pid();

-- 6. Verify recent audit activity
SELECT COUNT(*) AS total_events,
       MIN("timestamp") AS earliest_event,
       MAX("timestamp") AS latest_event,
       COUNT(*) FILTER (
           WHERE "timestamp" >= NOW() - INTERVAL '1 hour'
       ) AS events_last_hour
FROM audit_logs;

-- A prolonged absence of audit activity during working
-- hours should be investigated.

-- 7. Monitor audit table storage growth
SELECT pg_size_pretty(
    pg_total_relation_size('audit_logs')
) AS audit_storage_size;
