-- JAMEDIS: routine security monitoring
-- Run with an authorised monitoring account. All queries are read-only.

-- Authentication activity during the last 24 hours.
SELECT action, COUNT(*) AS total
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '24 hours'
  AND (action LIKE 'auth.%' OR action LIKE 'portal.%')
GROUP BY action
ORDER BY total DESC;

-- Repeated failed password or second-factor checks by source IP.
SELECT ip_address, COUNT(*) AS failed_attempts,
       MAX("timestamp") AS last_attempt
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '15 minutes'
  AND ip_address IS NOT NULL
  AND (action IN ('auth.login_failed', 'auth.2fa_failed', 'portal.login_failed')
       OR action LIKE 'portal.2fa_failed%')
GROUP BY ip_address
HAVING COUNT(*) >= 5
ORDER BY failed_attempts DESC;

-- Recent access denials.
SELECT id, actor_type, user_id, institution_id, action, status_code, "timestamp"
FROM audit_logs
WHERE status_code IN (401, 403)
  AND "timestamp" >= NOW() - INTERVAL '24 hours'
ORDER BY "timestamp" DESC
LIMIT 100;

-- Staff accessing unusually many distinct patient records.
SELECT user_id, institution_id, COUNT(DISTINCT patient_id) AS patients_accessed
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '10 minutes'
  AND actor_type = 'staff' AND user_id IS NOT NULL
  AND patient_id IS NOT NULL AND status_code BETWEEN 200 AND 299
GROUP BY user_id, institution_id
HAVING COUNT(DISTINCT patient_id) >= 50
ORDER BY patients_accessed DESC;

-- Daily event counts for the past seven days (Jamaica time).
SELECT ("timestamp" AT TIME ZONE 'America/Jamaica')::date AS activity_date,
       COUNT(*) AS total_events,
       COUNT(*) FILTER (WHERE status_code IN (401, 403)) AS denied_requests,
       COUNT(*) FILTER (WHERE status_code >= 500) AS server_errors
FROM audit_logs
WHERE "timestamp" >= NOW() - INTERVAL '7 days'
GROUP BY 1
ORDER BY 1 DESC;
