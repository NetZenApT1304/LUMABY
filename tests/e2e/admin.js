// Subscriber tracker (admin.html) against the real Supabase project:
// a temporary admin sees test subscribers correctly; a normal account and a
// signed-out visitor see nothing. Everything created is deleted at the end.
//   NODE_USE_ENV_PROXY=1 node tests/e2e/admin.js <screenshot dir> [url]
const { chromium } = require('playwright'); const { execFileSync } = require('child_process');
const S = process.argv[2] || '/tmp', BASE = process.argv[3] || 'http://127.0.0.1:8765/';
const URL = BASE.replace(/index\.html$/, '').replace(/\/?$/, '/') + 'admin.html';
const sql = q => { const out = execFileSync(require('path').join(__dirname, '..', 'q.sh'), [q]).toString().trim().split('\n'); const code = out.pop();
  if (!/HTTP 20/.test(code)) throw new Error('SQL failed: ' + out.join(' ').slice(0, 300)); return JSON.parse(out.join('\n')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (l, ok, x = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const stamp = Date.now(), PW = 'Admin-test-123';
const email = tag => `lumaby-e2e-adm-${tag}-${stamp}@mailinator.com`;

// Users made through Supabase's admin API (confirmed, with a password).
let admin;
async function adminClient() {
  const REF = 'pduixzudfizustabthwu';
  const keys = await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, { headers: process.env.SUPABASE_ACCESS_TOKEN ? { Authorization: 'Bearer ' + process.env.SUPABASE_ACCESS_TOKEN } : {} })).json();
  return require('@supabase/supabase-js').createClient(`https://${REF}.supabase.co`, keys.find(k => k.name === 'service_role').api_key, { auth: { persistSession: false } });
}
async function makeUser(tag) {
  const { data, error } = await admin.auth.admin.createUser({ email: email(tag), password: PW, email_confirm: true });
  if (error) throw error;
  return data.user.id;
}

(async () => {
  const ids = {};
  try {
    admin = await adminClient();
    for (const t of ['boss', 'nobody', 'paying', 'trial', 'leaving', 'play', 'late', 'gone']) ids[t] = await makeUser(t);
    sql(`insert into app_admins (user_id) values ('${ids.boss}')`);
    const sub = (u, extra) => sql(`insert into subscriptions (user_id, ${Object.keys(extra).join(', ')}) values ('${u}', ${Object.values(extra).map(v => v === null ? 'null' : typeof v === 'string' && !v.startsWith('now()') ? `'${v}'` : v).join(', ')})`);
    sub(ids.paying,  { provider: 'lemonsqueezy', status: 'active', plan: 'monthly', current_period_end: "now() + interval '20 days'" });
    sub(ids.trial,   { provider: 'lemonsqueezy', status: 'trialing', plan: 'yearly', current_period_end: "now() + interval '5 days'" });
    sub(ids.leaving, { provider: 'lemonsqueezy', status: 'cancelled', plan: 'monthly', cancel_at_period_end: true, expires_at: "now() + interval '9 days'" });
    sub(ids.play,    { provider: 'play', status: 'active', plan: 'yearly', play_purchase_token: 'tok-adm-' + stamp, expires_at: "now() + interval '300 days'" });
    sub(ids.late,    { provider: 'lemonsqueezy', status: 'past_due', plan: 'monthly' });
    sub(ids.gone,    { provider: 'lemonsqueezy', status: 'active', plan: 'monthly' });
    sql(`update subscriptions set status = 'expired', expires_at = now() - interval '1 hour' where user_id = '${ids.gone}'`);
    check('history: every change was recorded by the trigger', sql(`select count(*)::int n from subscription_events where user_id = '${ids.gone}'`)[0].n === 2);

    const b = await chromium.launch();
    const page = async () => { const p = await (await b.newContext({ viewport: { width: 1100, height: 900 } })).newPage(); p.on('pageerror', e => console.log('  pageerror:', e.message)); return p; };
    const signIn = async (p, tag) => { await p.goto(URL, { waitUntil: 'networkidle' }); await p.fill('#email', email(tag)); await p.fill('#password', PW); await p.click('#emailSignin'); await sleep(3000); };

    // signed out
    const O = await page(); await O.goto(URL, { waitUntil: 'networkidle' }); await sleep(800);
    check('signed out: sign-in only, no data', await O.locator('#signin').isVisible() && !(await O.locator('#dash').isVisible()));

    // a normal account
    const N = await page(); await signIn(N, 'nobody');
    check('normal account: "can\'t see the tracker", no data', await N.locator('#denied').isVisible() && !(await N.locator('#dash').isVisible()));
    const direct = await N.evaluate(async () => (await sb.rpc('admin_subscription_overview')).error?.message || 'got data');
    check('normal account calling the database directly is refused', /not_admin/.test(direct), direct);
    const events = await N.evaluate(async () => { const r = await sb.from('subscription_events').select('*'); return r.error ? 'refused' : r.data.length; });
    check('normal account can\'t read the history table', events === 'refused' || events === 0, String(events));

    // the admin
    const A = await page(); await signIn(A, 'boss');
    check('admin sees the dashboard', await A.locator('#dash').isVisible());
    const data = await A.evaluate(async () => (await sb.rpc('admin_subscription_overview')).data);
    const num = async id => Number((await A.locator('#' + id).innerText()).replace(/[^0-9.]/g, ''));
    check('tiles match the database', await num('t-active') === data.totals.active && await num('t-trial') === data.totals.trialing && await num('t-cancel') === data.totals.cancelling);
    check('test subscribers counted: 4 active, 1 trial, 1 cancelling, 1 payment problem (at least)',
      data.totals.active >= 4 && data.totals.trialing >= 1 && data.totals.cancelling >= 1 && data.totals.payment_problem >= 1, JSON.stringify(data.totals));
    check('MRR counts paying only (not trials), yearly as /12', data.totals.mrr >= 4.99 * 2 + 35.99 / 12 - 0.01 && data.totals.mrr_after_trials - data.totals.mrr >= 35.99 / 12 - 0.01, JSON.stringify([data.totals.mrr, data.totals.mrr_after_trials]));
    const rowOf = async tag => (await A.locator('#subTable tr', { hasText: email(tag) }).innerText().catch(() => '')).replace(/\s+/g, ' ');
    check('paying: Active, monthly, Website, renews', /Active monthly Website .*renews/.test(await rowOf('paying')), await rowOf('paying'));
    check('trial: Trial, yearly', /Trial yearly Website/.test(await rowOf('trial')), await rowOf('trial'));
    check('cancelling: Cancelling, ends', /Cancelling monthly Website .*ends/.test(await rowOf('leaving')), await rowOf('leaving'));
    check('Google Play subscriber shown as Google Play', /Active yearly Google Play/.test(await rowOf('play')), await rowOf('play'));
    check('payment problem flagged', /Payment problem/.test(await rowOf('late')), await rowOf('late'));
    check('ended subscriber listed as Ended (recent)', /Ended/.test(await rowOf('gone')), await rowOf('gone'));
    check('admin account itself not counted', !(await A.locator('#subTable').innerText()).includes(email('boss')));
    const thisWeek = data.weekly[data.weekly.length - 1];
    check('chart: this week has the new starts and the ending', data.weekly.length === 12 && thisWeek.started >= 4 && thisWeek.ended >= 1, JSON.stringify(thisWeek));
    check('chart drawn with bars and a table view', await A.locator('#chart path').count() >= 2 && (await A.locator('#weekTable tr').count()) === 13);
    check('recent activity lists the test subscribers', (await A.locator('#recentTable').innerText()).includes(email('trial')));
    await A.screenshot({ path: `${S}/admin.png`, fullPage: true });
    const M = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await M.goto(URL); await M.fill('#email', email('boss')); await M.fill('#password', PW); await M.click('#emailSignin'); await sleep(3000);
    const overflow = await M.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check('phone width: no sideways page scroll', !overflow);
    await M.screenshot({ path: `${S}/admin-phone.png`, fullPage: true });
    await b.close();
  } finally {
    const list = Object.values(ids).map(i => `'${i}'`).join(',');
    if (list) {
      sql(`delete from subscription_events where user_id in (${list})`);
      sql(`delete from auth.users where id in (${list})`);
      console.log('test accounts deleted:', Object.keys(ids).length);
    }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
