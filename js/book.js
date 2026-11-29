// Lumaby — Baby book.
// One part of the app script, loaded in order by index.html. All parts share one
// global scope; run `node tools/check-split.js` after moving code between files.
//  BABY BOOK MODULE
// =====================================================

const MONTH_NAMES = ['January','February','March','April','May','June',
  'July','August','September','October','November','December'];

// The month-by-month Book tab was replaced by the Health tab (js/health.js).
// The printable baby book stays: Insights > Milestones > "Download baby book".
function handleDigitalDownload() {
  if (!isPremium) { openModal('modal-upgrade'); return; }
  generatePDF(false);
}

// Month-by-month data for the printable book.
function buildMonthChapters(dob, ageMonths) {
  const months = [];
  const maxMonths = Math.min(ageMonths + 1, 12);
  for (let m = 0; m < maxMonths; m++) {
    const start = dob ? new Date(dob) : new Date();
    start.setMonth(start.getMonth() + m);
    start.setDate(1); start.setHours(0,0,0,0);
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    end.setDate(0); end.setHours(23,59,59,999);

    const monthLogs = logs.filter(l => {
      const t = new Date(l.time);
      return t >= start && t <= end;
    });

    const milestones = monthLogs.filter(l => l.type === 'milestone');
    const feeds = monthLogs.filter(l => l.type === 'feed').length;
    const sleeps = monthLogs.filter(l => l.type === 'sleep');
    const diapers = monthLogs.filter(l => l.type === 'diaper').length;
    const totalSleepH = Math.round(sleeps.reduce((s,l) => s + (l.durationMin||0), 0) / 60);

    const growthThisMonth = growthLogs.filter(g => {
      const d = new Date(g.date);
      return d >= start && d <= end;
    });
    const latestGrowth = growthThisMonth[growthThisMonth.length - 1];

    months.push({
      monthNum: m + 1,
      start, end,
      label: MONTH_NAMES[start.getMonth()] + ' ' + start.getFullYear(),
      milestones, feeds, sleeps: sleeps.length, diapers, totalSleepH,
      totalLogs: monthLogs.length, latestGrowth
    });
  }
  return months;
}

// == PDF Generation ==================================
async function generatePDF(forPrint = false) {
  // Load jsPDF from CDN
  openModal('modal-pdf-progress');
  const steps = ['pstep-1','pstep-2','pstep-3','pstep-4','pstep-5'];

  async function step(i, label) {
    document.getElementById('pdf-progress-label').textContent = label;
    steps.forEach((s,j) => {
      const el = document.getElementById(s);
      if (!el) return;
      el.className = 'pdf-step ' + (j < i ? 'done' : j === i ? 'active' : '');
    });
    await new Promise(r => setTimeout(r, 600));
  }

  try {
    await step(0, 'Gathering your logs...');

    // Load jsPDF dynamically
    if (!window.jspdf) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }

    await step(1, 'Collecting milestones...');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const W = 210, H = 297;
    const dob = profile?.dob ? new Date(profile.dob) : null;
    const ageMonths = dob ? Math.floor((Date.now() - dob) / (30.44 * 86400000)) : 0;

    // == Cover Page ==
    doc.setFillColor(196, 121, 90);
    doc.rect(0, 0, W, H, 'F');
    // Gradient overlay (approximate with multiple rects)
    for (let i = 0; i < 20; i++) {
      doc.setFillColor(212, 165, 160, 0.05 * i);
      doc.rect(0, H * (i/20), W, H/20, 'F');
    }
    // Dots pattern
    doc.setFillColor(255,255,255);
    for (let x = 10; x < W; x += 20) {
      for (let y = 10; y < H; y += 20) {
        doc.setFillColor(255,255,255);
        doc.setGState(new doc.GState({ opacity: 0.06 }));
        doc.circle(x, y, 1, 'F');
      }
    }
    doc.setGState(new doc.GState({ opacity: 1 }));

    // Baby emoji (as text)
    doc.setFontSize(64);
    doc.setTextColor(255,255,255);
    doc.text(profile?.emoji || '🌙', W/2, 80, { align: 'center' });

    doc.setFontSize(32);
    doc.setFont('helvetica','bold');
    doc.text((profile?.baby || 'Baby') + "'s Baby Book", W/2, 120, { align: 'center' });

    doc.setFontSize(14);
    doc.setFont('helvetica','normal');
    doc.text(dob ? 'Born ' + formatDate(dob.toISOString().split('T')[0]) : '', W/2, 136, { align: 'center' });

    // Stats bar
    doc.setFillColor(255,255,255);
    doc.setGState(new doc.GState({ opacity: 0.15 }));
    doc.roundedRect(20, H - 80, W - 40, 50, 8, 8, 'F');
    doc.setGState(new doc.GState({ opacity: 1 }));
    doc.setFontSize(22);
    doc.setFont('helvetica','bold');
    const statsArr = [
      [logs.length.toString(), 'moments'],
      [logs.filter(l=>l.type==='milestone').length.toString(), 'milestones'],
      [(ageMonths).toString(), 'months']
    ];
    const colW = (W - 40) / 3;
    statsArr.forEach((s, i) => {
      const cx = 20 + colW * i + colW / 2;
      doc.text(s[0], cx, H - 58, { align: 'center' });
      doc.setFontSize(10);
      doc.setFont('helvetica','normal');
      doc.text(s[1], cx, H - 50, { align: 'center' });
      doc.setFontSize(22);
      doc.setFont('helvetica','bold');
    });

    doc.setFontSize(10);
    doc.setFont('helvetica','normal');
    doc.text('Made with Lumaby · Baby Care Companion', W/2, H - 8, { align: 'center' });

    await step(2, 'Building month chapters...');

    // == Month Pages ==
    const months = buildMonthChapters(dob, ageMonths);
    const chapterColors = [
      [196,121,90],[140,169,181],[122,158,126],[184,165,200],
      [212,168,83],[212,165,160],[107,143,163],[158,122,122]
    ];

    for (let mi = 0; mi < months.length; mi++) {
      const m = months[mi];
      const col = chapterColors[mi % chapterColors.length];

      doc.addPage();

      // Header band
      doc.setFillColor(col[0], col[1], col[2]);
      doc.rect(0, 0, W, 50, 'F');

      // Month number circle
      doc.setFillColor(255,255,255);
      doc.setGState(new doc.GState({ opacity: 0.2 }));
      doc.circle(30, 25, 18, 'F');
      doc.setGState(new doc.GState({ opacity: 1 }));
      doc.setFontSize(20);
      doc.setFont('helvetica','bold');
      doc.setTextColor(255,255,255);
      doc.text(m.monthNum.toString(), 30, 29, { align: 'center' });

      // Month title
      doc.setFontSize(22);
      doc.text((profile?.baby || 'Baby') + ' at ' + m.monthNum + ' month' + (m.monthNum > 1 ? 's' : ''), 55, 22);
      doc.setFontSize(12);
      doc.setFont('helvetica','normal');
      doc.text(m.label, 55, 33);

      // Stats row
      doc.setFillColor(248,245,240);
      doc.rect(0, 50, W, 22, 'F');
      doc.setTextColor(74,55,40);
      doc.setFontSize(11);
      const statsRow = [
        m.totalSleepH ? m.totalSleepH + 'h sleep' : null,
        m.feeds ? m.feeds + ' feeds' : null,
        m.diapers ? m.diapers + ' diapers' : null,
        m.latestGrowth?.weight ? m.latestGrowth.weight + ' lbs' : null,
      ].filter(Boolean);

      let sx = 15;
      statsRow.forEach(stat => {
        doc.setFillColor(col[0], col[1], col[2]);
        doc.setGState(new doc.GState({ opacity: 0.15 }));
        const sw = doc.getTextWidth(stat) + 10;
        doc.roundedRect(sx - 5, 53, sw, 12, 3, 3, 'F');
        doc.setGState(new doc.GState({ opacity: 1 }));
        doc.setTextColor(74,55,40);
        doc.text(stat, sx, 61);
        sx += sw + 6;
      });

      // Milestones
      let y = 86;
      doc.setTextColor(74,55,40);
      if (m.milestones.length > 0) {
        doc.setFontSize(13);
        doc.setFont('helvetica','bold');
        doc.text('Milestones', 15, y);
        y += 10;

        m.milestones.forEach(ms => {
          if (y > H - 30) { doc.addPage(); y = 20; }
          doc.setFillColor(255,255,255);
          doc.setDrawColor(col[0], col[1], col[2]);
          doc.setLineWidth(0.5);
          doc.roundedRect(15, y - 6, W - 30, 22, 4, 4, 'FD');

          doc.setFontSize(16);
          doc.text(ms.icon || '⭐', 22, y + 9);
          doc.setFontSize(12);
          doc.setFont('helvetica','bold');
          doc.setTextColor(61,43,31);
          doc.text(ms.title, 35, y + 5);
          doc.setFont('helvetica','normal');
          doc.setFontSize(10);
          doc.setTextColor(138,112,96);
          doc.text(formatDate(ms.time.split('T')[0]), 35, y + 12);
          if (ms.detail) {
            const detail = ms.detail.length > 60 ? ms.detail.slice(0,60) + '...' : ms.detail;
            doc.text('"' + detail + '"', 55, y + 12);
          }
          y += 28;
        });
      } else {
        doc.setFontSize(12);
        doc.setFont('helvetica','italic');
        doc.setTextColor(138,112,96);
        doc.text(m.totalLogs > 0
          ? m.totalLogs + ' moments logged this month'
          : 'Nothing logged this month yet', 15, y);
      }

      // Page footer
      doc.setFontSize(9);
      doc.setTextColor(196,121,90);
      doc.text('Page ' + (mi + 2) + ' · Lumaby', W - 15, H - 8, { align: 'right' });
    }

    await step(3, 'Designing final pages...');

    // == Stats Summary Page ==
    doc.addPage();
    doc.setFillColor(61,43,31);
    doc.rect(0, 0, W, 40, 'F');
    doc.setFontSize(24);
    doc.setFont('helvetica','bold');
    doc.setTextColor(255,255,255);
    doc.text('The Full Picture', W/2, 26, { align: 'center' });

    const allStats = [
      ['🍼', logs.filter(l=>l.type==='feed').length, 'Total feeds'],
      ['🌿', logs.filter(l=>l.type==='diaper').length, 'Total diapers'],
      ['😴', Math.round(logs.filter(l=>l.type==='sleep').reduce((s,l)=>s+(l.durationMin||0),0)/60) + 'h', 'Total sleep'],
      ['⭐', logs.filter(l=>l.type==='milestone').length, 'Milestones'],
      ['📅', dob ? Math.floor((Date.now()-dob)/86400000) : 0, 'Days of life'],
      ['💕', logs.length, 'Total entries'],
    ];

    doc.setTextColor(61,43,31);
    let sy = 60;
    for (let si = 0; si < allStats.length; si += 2) {
      const [icon1, val1, lbl1] = allStats[si];
      const [icon2, val2, lbl2] = allStats[si + 1] || ['','',''];
      [[icon1,val1,lbl1,15],[icon2,val2,lbl2,W/2+5]].forEach(([ic,vl,lb,x]) => {
        if (!lb) return;
        doc.setFillColor(248,245,240);
        doc.roundedRect(x, sy - 8, 85, 28, 6, 6, 'F');
        doc.setFontSize(18); doc.text(ic, x + 10, sy + 8);
        doc.setFontSize(18); doc.setFont('helvetica','bold'); doc.setTextColor(61,43,31);
        doc.text(vl.toString(), x + 26, sy + 8);
        doc.setFontSize(10); doc.setFont('helvetica','normal'); doc.setTextColor(138,112,96);
        doc.text(lb, x + 26, sy + 16);
      });
      sy += 36;
    }

    // Growth table
    if (growthLogs.length > 0) {
      sy += 10;
      doc.setFontSize(14); doc.setFont('helvetica','bold'); doc.setTextColor(61,43,31);
      doc.text('Growth History', 15, sy);
      sy += 10;
      doc.setFontSize(10); doc.setFont('helvetica','normal');
      const gh = ['Date','Weight (lbs)','Height (in)','Head (cm)'];
      const colWidths = [50,40,40,40];
      let gx = 15;
      doc.setFillColor(61,43,31);
      gh.forEach((h,i) => {
        doc.setFillColor(61,43,31);
        doc.rect(gx, sy-5, colWidths[i], 8, 'F');
        doc.setTextColor(255,255,255);
        doc.text(h, gx+2, sy+1);
        gx += colWidths[i];
      });
      sy += 10;
      growthLogs.slice(-6).forEach((g,ri) => {
        gx = 15;
        if (ri % 2 === 0) { doc.setFillColor(248,245,240); doc.rect(15, sy-5, W-30, 8, 'F'); }
        doc.setTextColor(61,43,31);
        [formatDate(g.date), g.weight||'-', g.heightIn||'-', g.head||'-'].forEach((v,i) => {
          doc.text(v.toString(), gx+2, sy+1);
          gx += colWidths[i];
        });
        sy += 10;
      });
    }

    // Back cover
    doc.addPage();
    doc.setFillColor(253,246,238);
    doc.rect(0,0,W,H,'F');
    await addBrandMark(doc, 'brand/logo-mark.png', W/2 - 18, H/2 - 52, 36);
    doc.setFontSize(20); doc.setFont('helvetica','bold'); doc.setTextColor(196,121,90);
    doc.text('Made with love', W/2, H/2 + 10, { align:'center' });
    doc.setFontSize(12); doc.setFont('helvetica','normal'); doc.setTextColor(138,112,96);
    doc.text('Made with Lumaby · Baby Care Companion', W/2, H/2 + 24, { align:'center' });
    doc.text('lumabyy.netlify.app', W/2, H/2 + 36, { align:'center' });

    await step(4, 'Generating your PDF...');

    const filename = (profile?.baby || 'baby').toLowerCase().replace(/\s+/g,'-') + '-baby-book.pdf';
    doc.save(filename);

    closeModal('modal-pdf-progress');
    showToast('📖 Baby book downloaded!');

  } catch(e) {
    console.error('[Lumaby] PDF error:', e);
    closeModal('modal-pdf-progress');
    showToast('Could not generate PDF — please try again');
  }
}

// Check for print return
window.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  if (params.get('print') === 'success') {
    showToast('📬 Print order placed! Ships in 5-7 days');
    window.history.replaceState({}, '', window.location.pathname);
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(reg => {
        console.log('[Lumaby] Service worker registered:', reg.scope);
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              showToast('\uD83D\uDD04 Update available — refresh to get the latest');
            }
          });
        });
      })
      .catch(err => console.warn('[Lumaby] SW registration failed:', err));
  });
}

// =======================================
