// Lumaby — Health tab: appointments, temperature, medicine, vaccines,
// doctor visits, reactions and teeth in one place.
// One part of the app script, loaded in order by index.html. All parts share one
// global scope; run `node tools/check-split.js` after moving code between files.
//
// Health is free: it's safety information. The pediatrician report (PDF) and
// medicine reminders stay Premium.

function healthAgo(iso) {
  const ms = Date.now() - Date.parse(iso), m = Math.round(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60 ? (m % 60) + 'm ' : ''}ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
function healthDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
// open a log form; Doctor & vaccines can open on a given tab
function openHealthForm(type, tab) {
  if (tab) healthTab = tab;
  openLogModal(type);
}
function healthSection(id, icon, title, action, body) {
  return `<section class="health-card" id="${id}" aria-labelledby="${id}-title">
    <div class="hc-head"><h2 class="hc-title" id="${id}-title"><span aria-hidden="true">${icon}</span> ${title}</h2>${action || ''}</div>
    ${body}</section>`;
}
const healthAdd = (label, onclick) => `<button class="hc-add" onclick="${onclick}">+ ${label}</button>`;
const healthEmpty = text => `<p class="hc-empty">${text}</p>`;

function renderHealth() {
  const el = document.getElementById('healthContent'); if (!el) return;
  const by = t => logs.filter(l => l.type === t).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));

  // ── Appointments ──
  const appts = upcomingAppointments().slice(0, 5);
  const apptHtml = appts.length ? `<ul class="hc-list">${appts.map(a => `
      <li class="hc-row hc-appt" onclick="switchScreen('home', document.querySelector('[data-screen=home]')); selectDay('${a.time}')">
        <div class="hc-row-main"><div class="hc-row-title">${escHtml(a.title)}${a.provider ? ' · ' + escHtml(a.provider) : ''}</div>
          <div class="hc-row-sub">${fmtApptWhen(a.time)}${a.notes ? ' · ' + escHtml(a.notes) : ''}</div></div>
        ${a.remind?.length ? '<span class="hc-pill" title="Reminder set">🔔</span>' : ''}</li>`).join('')}</ul>`
    : healthEmpty('No upcoming appointments.');

  // ── Temperature ──
  const temps = by('temp');
  const lastT = temps[0];
  const tempHtml = lastT ? `
      <div class="hc-big ${lastT.fever ? 'hc-fever' : ''}">${(lastT.unit === 'C' ? lastT.tempC : lastT.tempF)?.toFixed(1)}<span>°${lastT.unit || 'F'}</span></div>
      <div class="hc-row-sub">${lastT.fever ? '<strong>Fever</strong> · ' : ''}${healthAgo(lastT.time)}</div>
      ${temps.length > 1 ? `<ul class="hc-list hc-compact">${temps.slice(1, 4).map(t => `<li class="hc-row"><span>${escHtml(t.detail)}</span><span class="hc-when">${healthDate(t.time)}</span></li>`).join('')}</ul>` : ''}`
    : healthEmpty('No temperatures logged.');

  // ── Medicine: last dose of each ──
  const meds = by('meds'), lastDose = new Map();
  meds.forEach(m => { const k = (m.title || 'Medicine').toLowerCase(); if (!lastDose.has(k)) lastDose.set(k, { ...m, today: 0 }); });
  const startOfDay = new Date().setHours(0, 0, 0, 0);
  meds.forEach(m => { const d = lastDose.get((m.title || 'Medicine').toLowerCase()); if (Date.parse(m.time) >= startOfDay) d.today++; });
  const medsHtml = (lastDose.size ? `<ul class="hc-list">${[...lastDose.values()].slice(0, 6).map(m => `
      <li class="hc-row"><div class="hc-row-main"><div class="hc-row-title">${escHtml(m.title)}</div>
        <div class="hc-row-sub">Last given ${healthAgo(m.time)}${m.detail ? ' · ' + escHtml(m.detail) : ''}${m.today ? ` · ${m.today} today` : ''}</div></div></li>`).join('')}</ul>`
      : healthEmpty('No medicine logged.'))
    + `<button class="hc-link" onclick="showRemindersModal()">🔔 Medicine reminders${isPremium ? '' : ' · Premium'}</button>`;

  // ── Vaccines ──
  const vax = by('health').filter(l => l.healthKind === 'vaccine');
  const doses = {};
  vax.forEach(v => (v.vaccines || []).forEach(n => { (doses[n] = doses[n] || []).push(v.time); }));
  const vaxHtml = vax.length ? `
      <div class="hc-chips">${Object.entries(doses).sort().map(([n, ts]) => `<span class="hc-chip">${escHtml(n)}${ts.length > 1 ? ` <b>×${ts.length}</b>` : ''}</span>`).join('')}</div>
      <ul class="hc-list hc-compact">${vax.slice(0, 4).map(v => `<li class="hc-row"><span>${escHtml((v.vaccines || []).join(', '))}${v.reactions?.length ? ' · reaction: ' + escHtml(v.reactions.join(', ')) : ''}</span><span class="hc-when">${healthDate(v.time)}</span></li>`).join('')}</ul>
      <p class="hc-note">Vaccine schedules differ by country and change over time. Check what's due next with your doctor.</p>`
    : healthEmpty('No vaccines logged yet. Add them from your baby\'s vaccine card.');

  // ── Doctor visits ──
  const visits = by('health').filter(l => l.healthKind === 'visit').slice(0, 5);
  const visitHtml = visits.length ? `<ul class="hc-list">${visits.map(v => `
      <li class="hc-row"><div class="hc-row-main"><div class="hc-row-title">${escHtml(v.title)}${v.provider ? ' · ' + escHtml(v.provider) : ''}</div>
        ${v.notes ? `<div class="hc-row-sub">${escHtml(v.notes)}</div>` : ''}</div><span class="hc-when">${healthDate(v.time)}</span></li>`).join('')}</ul>`
    : healthEmpty('No doctor visits logged.');

  // ── Reactions & allergies (foods + vaccines) ──
  const foodReactions = foodsTried().filter(f => f.reaction);
  const vaxReactions = vax.filter(v => v.reactions?.length);
  const reactHtml = foodReactions.length || vaxReactions.length ? `<ul class="hc-list hc-compact">
      ${foodReactions.map(f => `<li class="hc-row"><span>⚠️ ${escHtml(f.name)}</span><span class="hc-when">food · ${healthDate(f.last)}</span></li>`).join('')}
      ${vaxReactions.slice(0, 3).map(v => `<li class="hc-row"><span>${escHtml(v.reactions.join(', '))} after ${escHtml((v.vaccines || []).join(', '))}</span><span class="hc-when">vaccine · ${healthDate(v.time)}</span></li>`).join('')}</ul>`
    : healthEmpty('No reactions logged.');

  // ── Teeth ──
  const teeth = Object.keys(teethIn()).length;
  const teethHtml = `<div class="hc-big">${teeth}<span> of 20</span></div><div class="hc-row-sub">${teeth ? 'teeth in' : 'No teeth yet'}</div>`;

  el.innerHTML = `
    ${healthSection('hc-appts', '📅', 'Appointments', healthAdd('Add', "openHealthForm('health','appt')"), apptHtml)}
    <div class="hc-grid">
      ${healthSection('hc-temp', '🌡️', 'Temperature', healthAdd('Log', "openLogModal('temp')"), tempHtml)}
      ${healthSection('hc-teeth', '🦷', 'Teeth', healthAdd('Log', "openLogModal('tooth')"), teethHtml)}
    </div>
    ${healthSection('hc-meds', '💊', 'Medicine', healthAdd('Log a dose', "openLogModal('meds')"), medsHtml)}
    ${healthSection('hc-vax', '💉', 'Vaccines', healthAdd('Log', "openHealthForm('health','vaccine')"), vaxHtml)}
    ${healthSection('hc-visits', '🩺', 'Doctor visits', healthAdd('Log', "openHealthForm('health','visit')"), visitHtml)}
    ${healthSection('hc-react', '⚠️', 'Reactions & allergies', '', reactHtml)}
    <div class="pedi-report-card" onclick="showPediReport()">
      <div class="pedi-header"><div class="pedi-icon">📄</div>
        <div><div class="pedi-title">Pediatrician Report</div><div class="pedi-sub">PDF summary to bring to your next visit${isPremium ? '' : ' · Premium'}</div></div></div>
    </div>
    <p class="hc-disclaimer">Lumaby keeps your notes; it isn't medical advice. If your baby seems very unwell or has trouble breathing, or has a fever and is under 3 months old, call your doctor or emergency services.</p>`;
}

// ── Show it when the tab opens, and keep it current while it's open ──
const _healthOrigSwitchScreen = switchScreen;
switchScreen = function (name, btn) {
  _healthOrigSwitchScreen(name, btn);
  if (name === 'health') renderHealth();
};
const _healthOrigPushLog = pushLog;
pushLog = function (entry) {
  _healthOrigPushLog(entry);
  if (document.getElementById('screen-health')?.classList.contains('active')) renderHealth();
};
const _healthOrigDeleteLog = deleteLog;
deleteLog = function (id) {
  _healthOrigDeleteLog(id);
  if (document.getElementById('screen-health')?.classList.contains('active')) renderHealth();
};
