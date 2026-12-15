# Next release (bundle)

Netlify's free plan ran out of deploy credits on 2026-11-16; they reset on
**2026-12-15**. Until then, work collects on the branch
`claude/code-review-jl0e2n` and **nothing is deployed**: no pull requests
(they create Netlify previews) and no merges to `main` (they deploy).

## Already on `main`, waiting to deploy
- Load the app's scripts in parallel with `defer` (#20) — the live site
  has #19, which works but is slower to become ready on HTTP/1.1.

## In this bundle (on the branch)
- Test suites committed to the repo (`tests/`, `tests/run-all.sh`).
- Accessibility: pinch-zoom re-enabled; labels on every field; all tappable
  controls work as buttons (keyboard, switch control, screen readers);
  popups are real dialogs (focus moves in, Tab stays inside, Escape closes,
  focus returns); contrast meets WCAG AA in day and night mode; visible
  focus outline; reduced-motion support; landmarks; nothing cut off at 200%
  zoom. axe-core: 477 problem elements -> 0. New checks: `tests/e2e/a11y.js`,
  `keyboard.js`, `zoom.js`.
- Removed the Quick log row from the home screen (it scrolled sideways, cut
  buttons off and repeated the "Log something" grid). One-tap logging stays
  in the home-screen icon shortcuts and the timer bar.
- Upcoming doctor appointments (Doctor → Upcoming): date, time, type,
  doctor, notes and "remind me" times (day before / 2h / 1h / 30 min).
  The day is pink on the home day strip (deep pink when selected; the strip
  stretches up to 60 days ahead to reach it), a "next appointment" card sits
  on the home screen, and the server pushes a notification at each picked
  time (send-reminders.js; Premium, like the other reminders; switch in
  Reminders). No database change needed: appointments are ordinary synced
  logs (type `appointment`). Tests: `tests/e2e/appointments.js` and 12 new
  unit checks.
- New logo (the notched blossom, from the brand kit; same name). Files in
  `brand/` (SVG masters + BRAND.md) and `icons/` (app icons, new maskable
  Android icons, 180px apple-touch-icon, favicon). Sign-in and welcome
  screens show the logo lockup (mark + "Lumaby" + BABY TRACKER), with the
  on-brown mark in night mode. The PDF report header and baby book back
  cover use the mark (PDFs couldn't draw the old 🌸 emoji). Notifications
  get a one-colour badge (`icons/badge-96.png`). Icons were recompressed
  losslessly (pixel-identical, about 4x smaller). `store-icon-1024.png` is
  for the App Store / Google Play listings, not used by the web app. Test:
  `tests/e2e/brand.js`. After release, installed apps pick up the new home
  screen icon when the phone next checks the manifest (can take a day or
  so; reinstalling is instant).
- "Baby tracker" wording replaced with "Baby care companion": logo tagline
  (BABY CARE COMPANION), app name on phones / search, PDF footers, privacy
  page; "track" softened elsewhere ("Start tracking" -> "Let's begin"),
  except the Pump option, which keeps "Track volume".
- App store prep (see STORES.md): Delete my account (My Account → Delete
  account; DB function in 005_account_deletion.sql, already applied; blocks
  while a subscription will renew), deletion section on the privacy page,
  Sign in with Apple button (shows once Apple is enabled in Supabase), store
  screenshot generator (tools/store-screenshots.js). Fixed: "Manage
  Subscription" was defined twice and the second copy called a missing
  server function, so the button failed. Test: tests/e2e/deleteaccount.js.
- Android app (android/, Trusted Web Activity, com.lumaby.app 1.0.0) and
  /.well-known/assetlinks.json (served as JSON via netlify.toml). The
  Play-installed app opens full-screen only once assetlinks.json is live.
- Google Play billing: in the Android app Premium is bought through Google
  Play (js/billing.js); play-verify checks each purchase with Google and
  saves it; play-refresh (daily, netlify.toml) catches renewals and
  cancellations; migration 006 (applied) adds provider/play columns. The
  Lemon Squeezy webhook never overwrites a valid Play subscription. Needs
  env GOOGLE_PLAY_SERVICE_ACCOUNT on Netlify + products in Play Console
  (STORES.md). Manage Subscription and the delete-account message open the
  right store.

- Health tab replaces the Book tab: appointments, temperature, medicine
  (last dose of each), vaccines (doses per vaccine; no built-in schedule,
  since schedules differ by country), doctor visits, reactions & allergies,
  teeth, pediatrician report. Free (safety info); report and medicine
  reminders stay Premium. Milestones moved to Insights (free), with the
  printable baby book (Premium) under them. js/health.js; test
  tests/e2e/health.js. Store screenshots updated.

- Subscriber tracker: a separate private page, lumabyy.netlify.app/admin.html
  (not linked from the app, not indexed). Active subscribers, paying vs
  trial, cancelling, payment problems, estimated monthly revenue, plan and
  store split, accounts, weekly started/ended chart, subscriber list,
  recent activity. Data only from admin_subscription_overview(), which
  refuses anyone not in app_admins (owner's account added by hand).
  Migration 007 (applied): app_admins, subscription_events + trigger.
  Test: tests/e2e/admin.js.

## Ship checklist (on or after 2026-12-15)
1. Check credits: Netlify → team → Usage & billing.
2. `tests/run-all.sh` against a local copy: everything passes.
3. Open one pull request from the branch to `main`; wait for its preview.
4. Merge; confirm the production deploy is `ready` (not "Skipped").
5. `tests/run-all.sh https://lumabyy.netlify.app/` and the full sweep.
