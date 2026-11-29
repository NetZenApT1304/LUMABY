// Health tab (replaced the Book tab): sections, logging from it, free access,
// Premium parts, and milestones + the printable baby book in Insights.
//   node tests/e2e/health.js <screenshot dir> [url]
const { chromium } = require('playwright');
const S = process.argv[2] || '/tmp', BASE = process.argv[3] || 'http://127.0.0.1:8765/index.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (l, ok, x = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true })).newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('bloom_profile', JSON.stringify({ parent: 'Sam', baby: 'Luna', dob: '2026-05-01', emoji: '🌙' })); localStorage.setItem('bloom_nightMode', '"off"'); });
  await p.reload({ waitUntil: 'networkidle' });
  await p.evaluate(() => document.getElementById('auth-screen').classList.contains('visible') && skipAuth()); await sleep(600);
  const health = () => p.locator('#healthContent');
  const section = id => p.locator('#' + id);
  const add = e => p.evaluate(e => pushLog({ id: uid(), ...e }), e);
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();

  const nav = await p.locator('.bottom-nav').innerText();
  check('bottom tabs: Home, Insights, Schedule, Growth, Health (no Book)', /Health/i.test(nav) && !/Book/i.test(nav));
  await p.click('[data-screen=health]'); await sleep(400);
  check('free users can open Health (no upgrade screen)', await p.locator('#screen-health').evaluate(e => e.classList.contains('active')) && !(await p.locator('#modal-upgrade').evaluate(e => e.classList.contains('open'))));
  const titles = await p.locator('.hc-title').allInnerTexts();
  check('sections: appointments, temperature, teeth, medicine, vaccines, visits, reactions', ['Appointments', 'Temperature', 'Teeth', 'Medicine', 'Vaccines', 'Doctor visits', 'Reactions & allergies'].every(t => titles.some(x => x.includes(t))), JSON.stringify(titles));
  check('empty states explain what goes there', (await health().innerText()).includes('No upcoming appointments') && (await health().innerText()).includes('vaccine card'));

  // ── logging from Health opens the right form and Health updates ──
  await section('hc-appts').locator('.hc-add').click(); await sleep(400);
  check('Appointments "+ Add" opens Doctor on the Upcoming tab', (await p.locator('#log-modal-body .seg button.active').innerText()) === 'Upcoming');
  await p.fill('#hl-provider', 'Dr. Lee'); await p.locator('#log-modal-body >> text=Save appointment').click(); await sleep(400);
  check('Health shows the new appointment', /Checkup · Dr\. Lee/.test(await section('hc-appts').innerText()) && /Tomorrow at 9:00 AM/.test(await section('hc-appts').innerText()), await section('hc-appts').innerText());
  await section('hc-vax').locator('.hc-add').click(); await sleep(400);
  check('Vaccines "+ Log" opens Doctor on the Vaccines tab', (await p.locator('#log-modal-body .seg button.active').innerText()) === 'Vaccines');
  await p.evaluate(() => closeModal('modal-log'));
  await section('hc-visits').locator('.hc-add').click(); await sleep(400);
  check('Doctor visits "+ Log" opens the Doctor visit tab', (await p.locator('#log-modal-body .seg button.active').innerText()) === 'Doctor visit');
  await p.evaluate(() => closeModal('modal-log'));

  // ── contents ──
  await add({ type: 'temp', icon: '🌡️', title: 'Temperature', detail: '100.8 °F · Fever', time: ago(1), tempF: 100.8, tempC: 38.2, unit: 'F', fever: true });
  await add({ type: 'meds', icon: '💊', title: 'Infant acetaminophen', detail: '2.5 ml', time: ago(5) });
  await add({ type: 'meds', icon: '💊', title: 'Infant Acetaminophen', detail: '2.5 ml', time: ago(1) });
  await add({ type: 'meds', icon: '💊', title: 'Vitamin D drops', detail: '1 drop', time: ago(30) });
  await add({ type: 'health', icon: '💉', title: 'Vaccines', detail: '', time: ago(24 * 60), healthKind: 'vaccine', vaccines: ['DTaP', 'Hib'], reactions: [], notes: '' });
  await add({ type: 'health', icon: '💉', title: 'Vaccines', detail: '', time: ago(24 * 20), healthKind: 'vaccine', vaccines: ['DTaP', 'Rotavirus'], reactions: ['fever'], notes: '' });
  await add({ type: 'health', icon: '🩺', title: 'Checkup', detail: '', time: ago(24 * 20), healthKind: 'visit', provider: 'Dr. Lee', notes: 'Growing well' });
  await add({ type: 'solids', icon: '🥕', title: 'Solids', detail: '', time: ago(48), food: 'Egg', reaction: 'reaction' });
  await add({ type: 'tooth', icon: '🦷', title: 'New tooth!', detail: '', time: ago(72), tooth: 'P', symptoms: [], notes: '' });
  await p.evaluate(() => closeModal('modal-log')); await sleep(300);
  const t = await section('hc-temp').innerText();
  check('temperature: latest reading, marked as fever', /100\.8/.test(t) && /Fever/.test(t) && await section('hc-temp').locator('.hc-fever').count() === 1, t);
  const m = await section('hc-meds').innerText();
  check('medicine: one row per medicine (any capitals), latest dose first', (m.match(/acetaminophen/ig) || []).length === 1 && /Last given 1h ago · 2\.5 ml · 2 today/.test(m) && /Vitamin D drops/.test(m), m);
  const v = await section('hc-vax').innerText();
  check('vaccines: doses counted per vaccine', /DTaP ×2/.test(v) && /Hib/.test(v) && /Rotavirus/.test(v), v);
  check('vaccines: no made-up schedule, points to the doctor', /Check what's due next with your doctor/.test(v));
  check('visits listed', /Checkup · Dr\. Lee/.test(await section('hc-visits').innerText()) && /Growing well/.test(await section('hc-visits').innerText()));
  const r = await section('hc-react').innerText();
  check('reactions: food and vaccine reactions together', /Egg/.test(r) && /fever after DTaP, Rotavirus/.test(r), r);
  check('teeth: 1 of 20', /1\s*of 20/.test(await section('hc-teeth').innerText()));
  check('safety note at the bottom', /isn't medical advice/.test(await health().innerText()));
  await p.screenshot({ path: `${S}/health.png`, fullPage: true });

  // tapping an appointment opens that day on Home
  await section('hc-appts').locator('.hc-appt').first().click(); await sleep(500);
  check('tapping an appointment opens its day on Home', await p.evaluate(() => document.getElementById('screen-home').classList.contains('active') && dayKey(selectedDate) === dayKey(Date.now() + 864e5)));

  // ── Premium parts ──
  await p.click('[data-screen=health]'); await sleep(300);
  await p.locator('#healthContent .pedi-report-card').click(); await sleep(300);
  check('pediatrician report asks free users to upgrade', await p.locator('#modal-upgrade').evaluate(e => e.classList.contains('open')));
  await p.evaluate(() => closeModal('modal-upgrade'));

  // ── Insights: milestones + baby book ──
  await add({ type: 'milestone', icon: '😊', title: 'First real laugh', detail: 'At peekaboo', time: ago(24 * 30), milestoneEmoji: '😊' });
  await p.evaluate(() => closeModal('modal-log'));
  await p.click('[data-screen=insights]'); await sleep(600);
  const ms = await p.locator('#milestones-insights').innerText();
  check('Insights lists milestones with the baby\'s age', /First real laugh/.test(ms) && /\d+ months?/.test(ms), ms);
  check('milestones stay free (no lock)', await p.locator('#milestones-insights .premium-gate').count() === 0);
  await p.locator('#milestones-insights >> text=Download baby book').click(); await sleep(300);
  check('baby book download asks free users to upgrade', await p.locator('#modal-upgrade').evaluate(e => e.classList.contains('open')));
  await p.evaluate(() => closeModal('modal-upgrade'));
  await p.evaluate(() => { isPremium = true; renderInsights(); }); await sleep(300);
  const dl = p.waitForEvent('download', { timeout: 30000 });
  await p.locator('#milestones-insights >> text=Download baby book').click();
  const file = await dl;
  check('Premium: baby book PDF still downloads', /baby-book\.pdf$/.test(file.suggestedFilename()), file.suggestedFilename());

  check('no page errors', !errors.length, errors.join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
