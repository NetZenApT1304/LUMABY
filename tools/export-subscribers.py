#!/usr/bin/env python3
"""Export subscriber numbers for the "Lumaby subscribers" dashboard (a Claude
artifact, separate from the app). Stats only: no emails or other personal
details leave the database. Reads the Supabase database through tests/q.sh
(Supabase management API; needs the access token) and writes two JSON files,
one array of rows each:

  summary.json  one row: active, paying, trialing, cancelling, payment
                problems, estimated monthly revenue, plan and store split
  weekly.json   subscriptions started and ended per week, last 12 weeks

The owner's own account (app_admins) is left out.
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
  COUNT(*) FILTER (WHERE premium AND provider = 'play')::int AS google_play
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

out = sys.argv[1] if len(sys.argv) > 1 else '.'
os.makedirs(out, exist_ok=True)
for name, rows in [('summary', summary), ('weekly', weekly)]:
    with open(os.path.join(out, name + '.json'), 'w') as f:
        json.dump(rows, f, indent=0)
print(datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
      {'summary': summary[0], 'weeks': len(weekly)})
