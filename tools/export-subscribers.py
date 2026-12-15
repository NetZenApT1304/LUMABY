#!/usr/bin/env python3
"""Export subscriber numbers for the "Lumaby subscribers" dashboard (a Claude
artifact, separate from the app). Reads the Supabase database through
tests/q.sh (Supabase management API; needs the access token) and writes four
JSON files, one array of rows each:

  summary.json      one row: active, paying, trialing, cancelling, payment
                    problems, estimated monthly revenue, plan/store split, accounts
  weekly.json       subscriptions started and ended per week, last 12 weeks
  subscribers.json  current and recent subscribers
  activity.json     the 25 latest subscription changes

The owner's own account (app_admins) is left out everywhere.
    python3 tools/export-subscribers.py <output folder>
"""
import json, os, subprocess, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRICE = "CASE s.plan WHEN 'yearly' THEN 35.99 / 12 WHEN 'monthly' THEN 4.99 ELSE 0 END"
NOT_OWNER = "NOT IN (SELECT user_id FROM app_admins)"

def q(sql):
    out = subprocess.run([os.path.join(ROOT, 'tests', 'q.sh'), sql], capture_output=True, text=True).stdout.strip().split('\n')
    code = out.pop() if out else ''
    if 'HTTP 20' not in code:
        sys.exit('query failed: ' + ' '.join(out)[:300])
    return json.loads('\n'.join(out))

summary = q(f"""
WITH s AS (SELECT s.*, public.has_premium(s.user_id) AS premium, {PRICE} AS mv
           FROM subscriptions s WHERE s.user_id {NOT_OWNER})
SELECT
  COUNT(*) FILTER (WHERE premium)::int AS active,
  COUNT(*) FILTER (WHERE premium AND status <> 'trialing')::int AS paying,
  COUNT(*) FILTER (WHERE premium AND status = 'trialing')::int AS trialing,
  COUNT(*) FILTER (WHERE premium AND COALESCE(cancel_at_period_end, false))::int AS cancelling,
  COUNT(*) FILTER (WHERE status IN ('past_due', 'unpaid'))::int AS payment_problems,
  ROUND(COALESCE(SUM(mv) FILTER (WHERE premium AND status <> 'trialing'), 0)::numeric, 2)::float AS monthly_revenue,
  ROUND(COALESCE(SUM(mv) FILTER (WHERE premium), 0)::numeric, 2)::float AS monthly_revenue_if_trials_convert,
  COUNT(*) FILTER (WHERE premium AND plan = 'monthly')::int AS monthly_plan,
  COUNT(*) FILTER (WHERE premium AND plan = 'yearly')::int AS yearly_plan,
  COUNT(*) FILTER (WHERE premium AND provider = 'lemonsqueezy')::int AS website,
  COUNT(*) FILTER (WHERE premium AND provider = 'play')::int AS google_play,
  (SELECT COUNT(*) FROM auth.users WHERE id {NOT_OWNER})::int AS accounts,
  (SELECT COUNT(*) FROM auth.users WHERE id {NOT_OWNER} AND created_at > NOW() - INTERVAL '30 days')::int AS new_accounts_30d,
  (SELECT COUNT(*) FROM auth.users WHERE id {NOT_OWNER} AND last_sign_in_at > NOW() - INTERVAL '30 days')::int AS active_accounts_30d
FROM s""")

weekly = q(f"""
SELECT to_char(w.wk, 'YYYY-MM-DD') AS week,
  (SELECT COUNT(DISTINCT e.user_id) FROM subscription_events e
    WHERE e.at >= w.wk AND e.at < w.wk + INTERVAL '1 week' AND e.status IN ('active', 'trialing') AND e.user_id {NOT_OWNER}
      AND NOT EXISTS (SELECT 1 FROM subscription_events p WHERE p.user_id = e.user_id AND p.at < e.at AND p.status IN ('active', 'trialing')))::int AS started,
  (SELECT COUNT(DISTINCT e.user_id) FROM subscription_events e
    WHERE e.at >= w.wk AND e.at < w.wk + INTERVAL '1 week' AND e.status = 'expired' AND e.user_id {NOT_OWNER})::int AS ended
FROM generate_series(date_trunc('week', NOW()) - INTERVAL '11 weeks', date_trunc('week', NOW()), INTERVAL '1 week') AS w(wk)
ORDER BY w.wk""")

subscribers = q(f"""
SELECT u.email,
  CASE WHEN public.has_premium(s.user_id) THEN
         CASE WHEN COALESCE(s.cancel_at_period_end, false) THEN 'Cancelling'
              WHEN s.status = 'trialing' THEN 'Trial' ELSE 'Active' END
       WHEN s.status IN ('past_due', 'unpaid') THEN 'Payment problem'
       ELSE 'Ended' END AS status,
  COALESCE(s.plan, '') AS plan,
  CASE s.provider WHEN 'play' THEN 'Google Play' ELSE 'Website' END AS store,
  to_char(s.created_at, 'YYYY-MM-DD') AS since,
  to_char(COALESCE(s.current_period_end, s.expires_at), 'YYYY-MM-DD') AS renews_or_ends
FROM subscriptions s JOIN auth.users u ON u.id = s.user_id
WHERE s.user_id {NOT_OWNER}
  AND (public.has_premium(s.user_id) OR s.status IN ('past_due', 'unpaid') OR s.updated_at > NOW() - INTERVAL '60 days')
ORDER BY public.has_premium(s.user_id) DESC, s.created_at DESC""")

activity = q(f"""
SELECT to_char(e.at, 'YYYY-MM-DD') AS date, COALESCE(u.email, 'deleted account') AS email,
  CASE e.status WHEN 'trialing' THEN 'Started a free trial'
                WHEN 'active' THEN CASE WHEN e.cancelling THEN 'Turned off renewal' ELSE 'Paying' END
                WHEN 'cancelled' THEN 'Cancelled' WHEN 'expired' THEN 'Ended'
                WHEN 'past_due' THEN 'Payment failed' ELSE initcap(e.status) END AS change,
  COALESCE(e.plan, '') AS plan,
  CASE e.provider WHEN 'play' THEN 'Google Play' ELSE 'Website' END AS store
FROM subscription_events e LEFT JOIN auth.users u ON u.id = e.user_id
WHERE e.user_id {NOT_OWNER}
ORDER BY e.at DESC LIMIT 25""")

out = sys.argv[1] if len(sys.argv) > 1 else '.'
os.makedirs(out, exist_ok=True)
for name, rows in [('summary', summary), ('weekly', weekly), ('subscribers', subscribers), ('activity', activity)]:
    with open(os.path.join(out, name + '.json'), 'w') as f:
        json.dump(rows, f, indent=0)
print(datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
      {'summary': summary[0], 'weeks': len(weekly), 'subscribers': len(subscribers), 'activity': len(activity)})
