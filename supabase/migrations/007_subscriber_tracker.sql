-- ═══════════════════════════════════════════════════
--  LUMABY — Subscriber tracking (for the private "Lumaby subscribers" dashboard,
--  a Claude artifact; see tools/export-subscribers.py)
--  Run after 006_play_billing.sql. Safe to re-run.
--
--  • app_admins: who may see the tracker. Add the owner's account by hand
--    (not in this file, so no personal details are in the repo):
--      insert into app_admins (user_id) select id from auth.users where email = '<owner email>';
--  • subscription_events: every change to a subscription (new, trial →
--    paying, cancelled, expired…), written by a trigger, so the tracker can
--    show history. Nobody can read it through the API.
--  • admin_subscription_overview(): everything the page shows, in one call.
--    Refuses anyone who isn't in app_admins.
-- ═══════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS app_admins (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE app_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_admins FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS subscription_events (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL,
  provider    TEXT,
  status      TEXT,
  plan        TEXT,
  cancelling  BOOLEAN,
  at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS subscription_events_at ON subscription_events (at);
ALTER TABLE subscription_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON subscription_events FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_subscription_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT'
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR COALESCE(NEW.cancel_at_period_end, false) IS DISTINCT FROM COALESCE(OLD.cancel_at_period_end, false) THEN
    INSERT INTO subscription_events (user_id, provider, status, plan, cancelling)
    VALUES (NEW.user_id, NEW.provider, NEW.status, NEW.plan, COALESCE(NEW.cancel_at_period_end, false));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS subscriptions_log_event ON subscriptions;
CREATE TRIGGER subscriptions_log_event AFTER INSERT OR UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.log_subscription_event();

-- History so far: one event per existing subscription, at its start.
INSERT INTO subscription_events (user_id, provider, status, plan, cancelling, at)
SELECT s.user_id, s.provider, s.status, s.plan, COALESCE(s.cancel_at_period_end, false), COALESCE(s.created_at, NOW())
FROM subscriptions s
WHERE NOT EXISTS (SELECT 1 FROM subscription_events e WHERE e.user_id = s.user_id);

CREATE OR REPLACE FUNCTION public.admin_subscription_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_admins WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'not_admin';
  END IF;

  WITH subs AS (
    SELECT s.*, u.email, u.created_at AS joined,
           public.has_premium(s.user_id) AS premium,
           CASE s.plan WHEN 'yearly' THEN 35.99 / 12 WHEN 'monthly' THEN 4.99 ELSE 0 END AS monthly_value
    FROM subscriptions s JOIN auth.users u ON u.id = s.user_id
    WHERE u.id NOT IN (SELECT user_id FROM app_admins)
  ),
  weeks AS (
    SELECT generate_series(date_trunc('week', NOW()) - INTERVAL '11 weeks', date_trunc('week', NOW()), INTERVAL '1 week') AS wk
  )
  SELECT jsonb_build_object(
    'generated_at', NOW(),
    'totals', (SELECT jsonb_build_object(
        'active',     COUNT(*) FILTER (WHERE premium),
        'paying',     COUNT(*) FILTER (WHERE premium AND status <> 'trialing'),
        'trialing',   COUNT(*) FILTER (WHERE premium AND status = 'trialing'),
        'cancelling', COUNT(*) FILTER (WHERE premium AND COALESCE(cancel_at_period_end, false)),
        'payment_problem', COUNT(*) FILTER (WHERE status IN ('past_due', 'unpaid')),
        'mrr',        ROUND(COALESCE(SUM(monthly_value) FILTER (WHERE premium AND status <> 'trialing'), 0)::numeric, 2),
        'mrr_after_trials', ROUND(COALESCE(SUM(monthly_value) FILTER (WHERE premium), 0)::numeric, 2),
        'monthly',    COUNT(*) FILTER (WHERE premium AND plan = 'monthly'),
        'yearly',     COUNT(*) FILTER (WHERE premium AND plan = 'yearly'),
        'web',        COUNT(*) FILTER (WHERE premium AND provider = 'lemonsqueezy'),
        'play',       COUNT(*) FILTER (WHERE premium AND provider = 'play')
      ) FROM subs),
    'accounts', (SELECT jsonb_build_object(
        'total',        COUNT(*),
        'new_30d',      COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '30 days'),
        'active_30d',   COUNT(*) FILTER (WHERE last_sign_in_at > NOW() - INTERVAL '30 days')
      ) FROM auth.users WHERE id NOT IN (SELECT user_id FROM app_admins)),
    'subscribers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'email', email, 'provider', provider, 'plan', plan, 'status', status, 'premium', premium,
        'cancelling', COALESCE(cancel_at_period_end, false),
        'since', created_at, 'period_end', COALESCE(current_period_end, expires_at), 'expires_at', expires_at
      ) ORDER BY premium DESC, created_at DESC)
      FROM subs WHERE premium OR status IN ('past_due', 'unpaid') OR updated_at > NOW() - INTERVAL '60 days'), '[]'::jsonb),
    'weekly', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'week', w.wk::date,
        'started', (SELECT COUNT(DISTINCT e.user_id) FROM subscription_events e
                    WHERE e.at >= w.wk AND e.at < w.wk + INTERVAL '1 week' AND e.status IN ('active', 'trialing')
                      AND e.user_id NOT IN (SELECT user_id FROM app_admins)
                      AND NOT EXISTS (SELECT 1 FROM subscription_events p WHERE p.user_id = e.user_id AND p.at < e.at AND p.status IN ('active', 'trialing'))),
        'ended',   (SELECT COUNT(DISTINCT e.user_id) FROM subscription_events e
                    WHERE e.at >= w.wk AND e.at < w.wk + INTERVAL '1 week' AND e.status = 'expired'
                      AND e.user_id NOT IN (SELECT user_id FROM app_admins))
      ) ORDER BY w.wk) FROM weeks w), '[]'::jsonb),
    'recent', COALESCE((SELECT jsonb_agg(r) FROM (
        SELECT jsonb_build_object('at', e.at, 'email', u.email, 'provider', e.provider, 'plan', e.plan,
                                  'status', e.status, 'cancelling', e.cancelling) r
        FROM subscription_events e LEFT JOIN auth.users u ON u.id = e.user_id
        WHERE e.user_id NOT IN (SELECT user_id FROM app_admins)
        ORDER BY e.at DESC LIMIT 25) x), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.admin_subscription_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_subscription_overview() TO authenticated;
