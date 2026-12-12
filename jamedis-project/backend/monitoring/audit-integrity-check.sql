-- JAMEDIS: audit configuration checks (read-only)

-- Both expected audit protection triggers should be present and enabled.
SELECT tgname AS trigger_name, tgenabled AS enabled_mode,
       pg_get_triggerdef(oid) AS definition
FROM pg_trigger
WHERE tgrelid = 'audit_logs'::regclass
  AND NOT tgisinternal
ORDER BY tgname;

-- Check the privileges of the account running this script.
SELECT current_user AS database_role,
       has_table_privilege(current_user, 'audit_logs', 'SELECT') AS can_read,
       has_table_privilege(current_user, 'audit_logs', 'INSERT') AS can_insert,
       has_table_privilege(current_user, 'audit_logs', 'UPDATE') AS can_update,
       has_table_privilege(current_user, 'audit_logs', 'DELETE') AS can_delete,
       has_table_privilege(current_user, 'audit_logs', 'TRUNCATE') AS can_truncate;

-- Identify the table owner, who can change audit protections.
SELECT schemaname, tablename, tableowner
FROM pg_tables
WHERE tablename = 'audit_logs';

-- Encryption status of this database connection only.
SELECT ssl, version, cipher, bits
FROM pg_stat_ssl
WHERE pid = pg_backend_pid();

-- Confirm whether audit records are being received.
SELECT COUNT(*) AS total_events,
       MIN("timestamp") AS earliest_event,
       MAX("timestamp") AS latest_event
FROM audit_logs;
