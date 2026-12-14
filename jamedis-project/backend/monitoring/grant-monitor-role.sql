-- JAMEDIS Restricted Monitoring Account
-- Maintainer: Verton Douglas
--
-- Execute this script as the authorised database owner.
-- Do not store database passwords in this file.

BEGIN;

-- Allow access to the application schema.
GRANT USAGE ON SCHEMA public TO monitor_user;

-- Remove direct existing privileges on monitored tables.
REVOKE ALL PRIVILEGES ON TABLE
    public.audit_logs,
    public.patient_institution_access
FROM monitor_user;

-- Grant read-only access to required monitoring tables.
GRANT SELECT ON TABLE
    public.audit_logs,
    public.patient_institution_access
TO monitor_user;

COMMIT;

-- Verify effective permissions.
SELECT table_name,
       has_table_privilege(
           'monitor_user', table_name, 'SELECT'
       ) AS can_read,
       has_table_privilege(
           'monitor_user', table_name, 'INSERT'
       ) AS can_insert,
       has_table_privilege(
           'monitor_user', table_name, 'UPDATE'
       ) AS can_update,
       has_table_privilege(
           'monitor_user', table_name, 'DELETE'
       ) AS can_delete,
       has_table_privilege(
           'monitor_user', table_name, 'TRUNCATE'
       ) AS can_truncate
FROM (
    VALUES
        ('public.audit_logs'),
        ('public.patient_institution_access')
) AS monitored_tables(table_name);

-- Expected results:
-- can_read = true
-- All modification permissions = false
--
-- If modification permissions remain enabled,
-- investigate inherited roles and PUBLIC grants.
-- Do not use the account until permissions are verified.
