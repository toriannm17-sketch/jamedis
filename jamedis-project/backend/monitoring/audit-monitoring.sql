-- JAMEDIS Database Security Monitoring
-- Maintainer: Verton Douglas
-- Run daily during active operation and after security incidents.
-- Run short-window detection queries frequently during operation.

-- 1. Daily security activity summary
SELECT action, status_code, COUNT(*) AS total_events
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '24 hours'
GROUP BY action, status_code
ORDER BY total_events DESC;

-- 2. Repeated failed authentication and check-in attempts
SELECT ip_address,
       COUNT(*) AS failed_attempts,
       MAX("timestamp") AS last_attempt
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '15 minutes'
  AND ip_address IS NOT NULL
  AND (
      action IN (
          'auth.login_failed',
          'auth.2fa_failed',
          'portal.login_failed'
      )
      OR action LIKE 'portal.2fa_failed%'
      OR action LIKE 'patient.checkin_failed%'
  )
GROUP BY ip_address
HAVING COUNT(*) >= 5
ORDER BY failed_attempts DESC;

-- 3. Recent access denials and account restrictions
-- Requests blocked by the global rate limiter before
-- audit middleware are not recorded in audit_logs.
-- Review hosting logs for those requests.

SELECT id, actor_type, user_id, institution_id,
       action, status_code, "timestamp"
FROM audit_logs
WHERE status_code IN (401, 403, 423, 429)
  AND "timestamp" >= NOW() - INTERVAL '24 hours'
ORDER BY "timestamp" DESC;

-- 4. Excessive patient searches and failed check-ins
SELECT user_id,
       institution_id,
       COUNT(*) FILTER (
           WHERE action = 'patient.search'
       ) AS searches,
       COUNT(*) FILTER (
           WHERE action LIKE 'patient.checkin_failed%'
       ) AS failed_checkins
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '10 minutes'
  AND actor_type = 'staff'
  AND user_id IS NOT NULL
GROUP BY user_id, institution_id
HAVING COUNT(*) FILTER (
           WHERE action = 'patient.search'
       ) >= 30
    OR COUNT(*) FILTER (
           WHERE action LIKE 'patient.checkin_failed%'
       ) >= 5
ORDER BY failed_checkins DESC, searches DESC;

-- 5. Override and emergency access awaiting review
SELECT patient_id,
       institution_id,
       verification_method,
       checked_in_by_user_id,
       checked_in_at,
       expires_at,
       override_reason
FROM patient_institution_access
WHERE needs_review
ORDER BY checked_in_at DESC;

-- 6. Unusually high patient access volume
-- Low-priority supplementary monitoring check.

SELECT user_id,
       institution_id,
       COUNT(DISTINCT patient_id) AS patients_accessed
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '10 minutes'
  AND actor_type = 'staff'
  AND user_id IS NOT NULL
  AND patient_id IS NOT NULL
  AND status_code BETWEEN 200 AND 299
GROUP BY user_id, institution_id
HAVING COUNT(DISTINCT patient_id) >= 50
ORDER BY patients_accessed DESC;

-- 7. Recent failed patient verification events
SELECT id, user_id, institution_id,
       patient_id, action, status_code, "timestamp"
FROM audit_logs
WHERE action LIKE 'patient.checkin_failed%'
  AND "timestamp" >= NOW() - INTERVAL '24 hours'
ORDER BY "timestamp" DESC;

-- Monitoring results require investigation.
-- A flagged event alone does not establish misconduct.
