// What a customer costs. On top, the landing-page campaign's one number —
// what a customer who stayed cost — and under it its ads, cheapest first. The table
// per door, the campaigns and the landing-page answers wait behind a click.

import { costReport } from '../analytics.js';
import { esc, fmtNum, pct1, plural, isoDay, addDays, fmtDateTime } from '../util.js';
import * as store from '../store.js';

const RANGES = [
  { id: '7', label: '7 ימים', days: 7 },
  { id: '30', label: '30 ימים', days: 30 },
  { id: 'all', label: 'הכל', days: null },
];
const ui = {
  range: sessionStorage.getItem('ribak:costRange') || 'all',
  from: sessionStorage.getItem('ribak:costFrom') || '',
  to: sessionStorage.getItem('ribak:costTo') || '',
  open: '',
  campaigns: false,
  all: false,
};
const keep = () => {
  sessionStorage.setItem('ribak:costRange', ui.range);
  sessionStorage.setItem('ribak:costFrom', ui.from);
  sessionStorage.setItem('ribak:costTo', ui.to);
};
function period() {
  if (ui.range === 'custom') return { from: ui.from, to: ui.to };
  const r = RANGES.find(x => x.id === ui.range) || RANGES[2];
  return r.days ? { from: isoDay(addDays(new Date(), -(r.days - 1))), to: '' } : { from: '', to: '' };
}

const shekel = n => '₪' + (n < 100 ? fmtNum(Math.round(n * 10) / 10) : fmtNum(Math.round(n)));
const per = (spend, n) => (spend && n ? shekel(spend / n) : '–');

// "45% · 5 מתוך 11", and whoever it is still too early to judge.
function secondCell(r) {
  if (!r.trial) return '–';
  const wait = r.early ? `<small class="muted"> · ${fmtNum(r.early)} מוקדם לדעת</small>` : '';
  if (!r.known) return `<small class="muted">עוד מוקדם לדעת (${fmtNum(r.early)})</small>`;
  return `<b>${pct1(r.cont, r.known)}%</b> <small class="muted">${fmtNum(r.cont)} מתוך ${fmtNum(r.known)}</small>${wait}`;
}
function costCell(r) {
  if (r.spend === null) return '–';
  if (!r.cont) return `<small class="muted">עוד אין · הוצאה ${shekel(r.spend)}</small>`;
  return `<b>${shekel(r.spend / r.cont)}</b>`;
}

function detail(r) {
  const step = (label, n, of, cost = true) => `<tr>
      <td>${label}</td><td class="num">${fmtNum(n)}</td>
      <td class="num">${of === null ? '' : of ? `${pct1(n, of)}%` : '–'}</td>
      <td class="num">${cost ? per(r.spend, n) : ''}</td></tr>`;
  const qualified = r.leads - r.disq;
  const leadCost = r.spend && r.leads ? r.spend / r.leads : null;
  const notes = [
    `מליד לשבוע ניסיון: <b>${pct1(r.trial, qualified)}%</b> (${fmtNum(r.trial)} מתוך ${fmtNum(qualified)} לידים כשירים)`,
    r.disq ? `נפסלו: <b>${plural(r.disq, 'ליד אחד', `${fmtNum(r.disq)} לידים`)}</b>${leadCost ? ` · ${shekel(r.disq * leadCost)} הלכו עליהם` : ''}` : '',
    r.early ? `עוד מוקדם לדעת: <b>${fmtNum(r.early)}</b> (עבר פחות משבוע מהמשלוח)` : '',
    r.occasional ? `מזמינות מדי פעם: <b>${fmtNum(r.occasional)}</b> (נספרות כמי שלא המשיכה)` : '',
  ].filter(Boolean);
  const ads = r.ads || [];
  return `<div class="cost-detail">
    <table class="table table--steps">
      <thead><tr><th>שלב</th><th class="num">כמה</th><th class="num">מהשלב הקודם</th><th class="num">עלות לכל אחת</th></tr></thead>
      <tbody>
        ${step('לידים נכנסו', r.leads, null)}
        ${step('ענו בטלפון', r.answered, r.leads, false)}
        ${step('עברו שיחת מכירה', r.pitched, r.answered)}
        ${step('סגרו שבוע ניסיון', r.trial, r.pitched)}
        ${step('קיבלו משלוח', r.delivered, r.trial, false)}
        ${step('הזמינו שבוע נוסף', r.cont, r.known)}
        ${step('נהיו מנויים', r.subs, r.cont, false)}
      </tbody>
    </table>
    <ul class="cost-notes">${notes.map(n => `<li>${n}</li>`).join('')}</ul>
    ${ads.length ? `<table class="table table--ads">
      <thead><tr><th>מודעה</th><th class="num">הוצאה</th><th class="num">לידים</th><th class="num">עלות לליד</th>
        <th class="num">סגרו ניסיון</th><th class="num">המשיכו</th></tr></thead>
      <tbody>${ads.map(a => `<tr>
        <td>${esc(a.label)}</td><td class="num">${a.spend === null ? '–' : shekel(a.spend)}</td>
        <td class="num">${fmtNum(a.leads)}</td><td class="num">${per(a.spend, a.leads)}</td>
        <td class="num">${fmtNum(a.trial)}</td><td class="num">${a.known ? `${fmtNum(a.cont)} מתוך ${fmtNum(a.known)}` : a.early ? 'מוקדם' : '–'}</td>
      </tr>`).join('')}</tbody>
    </table>` : ''}
  </div>`;
}

// Where the money figures come from, in one line: read from Meta by the
// server, and when. Nothing here is typed in.
function spendLine(spend) {
  if (!spend.configured) return '<p class="muted">ההוצאה תופיע כאן לבד אחרי שיחובר מפתח של מטא</p>';
  if (spend.error && !spend.at) return `<p class="cost-live__bad">מטא לא ענתה: <span dir="ltr">${esc(spend.error)}</span></p>`;
  return `<p class="muted">ההוצאה נמשכת ממטא לבד, כל שעה${spend.at ? ` · עודכן ${esc(fmtDateTime(spend.at))}` : ''}</p>
    ${spend.error ? `<p class="cost-live__bad">העדכון האחרון נכשל: <span dir="ltr">${esc(spend.error)}</span></p>` : ''}
    <button class="linkish" data-spend-refresh>עדכון עכשיו</button>`;
}

// One tick per campaign that spent money in the period. A campaign that is
// not there to bring customers is unticked once and stays out.
function campaignsPanel(campaigns) {
  if (!campaigns.length) return '';
  return `<details class="more-data" data-campaigns ${ui.campaigns ? 'open' : ''}>
    <summary>אילו קמפיינים נספרים בהוצאה</summary>
    <ul class="cost-campaigns">${campaigns.map(c => `<li><label>
      <input type="checkbox" data-campaign="${esc(c.name)}" ${c.off ? '' : 'checked'}>
      <span>${esc(c.name)}</span> <small class="muted">${shekel(c.spend)}</small></label></li>`).join('')}</ul>
  </details>`;
}

function intakePanel(intake) {
  if (!intake.length) return '';
  return `<section class="panel">
    <header class="panel__head"><div><h2>אילו תשובות מנבאות לקוחה</h2>
      <p class="muted">לפי מה שענו בדף הנחיתה לפני השיחה</p></div></header>
    <div class="intake-grid">
      ${intake.map(q => `<table class="table table--intake">
        <thead><tr><th>${esc(q.question)}</th><th class="num">לידים</th><th class="num">סגרו ניסיון</th><th class="num">המשיכו</th></tr></thead>
        <tbody>${q.answers.map(a => `<tr>
          <td>${esc(a.answer)}</td><td class="num">${fmtNum(a.leads)}</td>
          <td class="num">${fmtNum(a.trial)} <small class="muted">${pct1(a.trial, a.leads - a.disq)}%</small></td>
          <td class="num">${a.known ? `${fmtNum(a.cont)} מתוך ${fmtNum(a.known)}` : a.early ? 'מוקדם' : '–'}</td>
        </tr>`).join('')}</tbody>
      </table>`).join('')}
    </div>
  </section>`;
}

// The whole screen in one glance: for each paid door, what one customer
// who stayed cost, and the few counts behind it in plain words. The table
// and everything else sit under "כל הפרטים".
function simpleCard(r) {
  const big = r.cont && r.spend ? shekel(r.spend / r.cont) : null;
  const facts = [
    r.spend ? `שמת ${shekel(r.spend)}` : '',
    `${plural(r.leads, 'ליד אחד', `${fmtNum(r.leads)} לידים`)}`,
    `${fmtNum(r.trial)} סגרו`,
    `${fmtNum(r.cont)} המשיכו`,
  ].filter(Boolean).join(' · ');
  return `<div class="cost-card">
    <div class="cost-card__src">${esc(r.label)}</div>
    ${big ? `<div class="cost-card__big">${big}</div><div class="cost-card__what">ללקוחה שהמשיכה</div>`
    : `<div class="cost-card__big cost-card__big--none">עוד אין</div><div class="cost-card__what">${r.early ? `${fmtNum(r.early)} עוד מוקדם לדעת` : 'אף לקוחה לא המשיכה עדיין'}</div>`}
    <div class="cost-card__facts">${facts}</div>
  </div>`;
}
// Which ad to put the money on: every landing-page ad that spent real
// money or brought a lead, cheapest customer first, then the ones that
// have not sold yet, biggest spend first. A customer here is someone who
// bought a first week — that shows up weeks before "stayed" does.
const SMALL = 20;
function adsPanel(r) {
  const all = (r.ads || []).filter(a => a.spend !== null);
  const shown = all.filter(a => a.leads || (a.spend || 0) >= SMALL);
  const rest = all.length - shown.length;
  if (!shown.length) return '';
  const sold = shown.filter(a => a.trial).sort((a, b) => a.spend / a.trial - b.spend / b.trial);
  const none = shown.filter(a => !a.trial).sort((a, b) => (b.spend || 0) - (a.spend || 0));
  const buyers = shown.reduce((n, a) => n + a.trial, 0);
  const best = sold[0];
  const row = (a, top) => `<li class="ad-rank ${top ? 'ad-rank--top' : ''} ${a.trial ? '' : 'ad-rank--none'}">
      <div class="ad-rank__name">${esc(a.label)}${top ? ' <span class="ad-rank__tag">הכי משתלמת</span>' : ''}</div>
      <div class="ad-rank__cost">${a.trial ? `${shekel(a.spend / a.trial)} <small>ללקוחה</small>` : '<small>עוד אין לקוחה</small>'}</div>
      <div class="ad-rank__facts muted">שמת ${shekel(a.spend || 0)} · ${plural(a.leads, 'ליד אחד', `${fmtNum(a.leads)} לידים`)} · ${plural(a.trial, 'לקוחה אחת', `${fmtNum(a.trial)} לקוחות`)}</div>
    </li>`;
  return `<section class="panel">
    <header class="panel__head"><div><h2>איזו מודעה מביאה לקוחות</h2>
      <p class="muted">לקוחה = קנתה שבוע. הכי זולה למעלה.</p></div></header>
    ${best ? `<p class="cost-verdict">הכי משתלמת: ${esc(best.label)}. כל לקוחה ממנה עלתה ${shekel(best.spend / best.trial)}.</p>` : '<p class="cost-verdict">עוד אף מודעה לא הביאה לקוחה.</p>'}
    ${buyers < 5 ? '<p class="muted">עדיין מעט לקוחות, אז זה כיוון ולא החלטה סופית.</p>' : ''}
    <ol class="ad-ranks">${sold.map((a, i) => row(a, i === 0)).join('')}${none.map(a => row(a, false)).join('')}</ol>
    ${rest ? `<p class="muted">ועוד ${plural(rest, 'מודעה אחת', `${fmtNum(rest)} מודעות`)} שכמעט לא הוציאו כסף.</p>` : ''}
  </section>`;
}

export function render(root, state) {
  const spend = store.getAdDays();
  const rep = costReport(state.leads, period(), spend.ads, store.getAds(), store.getCampaignsOff());
  // Ask the server for its latest copy; when a newer one arrives the store
  // says so and this screen is drawn again.
  store.loadAdSpend();
  // Money was only spent on some of the doors, so the bottom line divides
  // it by the customers those doors brought and not by everyone.
  const paid = rep.rows.filter(r => r.spend !== null);
  const paidTotal = { ...rep.total, cont: paid.reduce((n, r) => n + r.cont, 0), contAll: rep.total.cont, paidOnly: paid.length < rep.rows.filter(r => r.leads).length };
  const line = (r, total = false) => {
    const open = !total && ui.open === r.id;
    return `<tr class="${total ? 'cost-total' : 'cost-row'} ${open ? 'is-open' : ''}" ${total ? '' : `data-cost-row="${r.id}"`}>
      <td>${total ? esc(r.label) : `<button class="cost-toggle" aria-expanded="${open}"><span class="cost-caret" aria-hidden="true">${open ? '▾' : '◂'}</span> ${esc(r.label)}</button>`}</td>
      <td class="num">${fmtNum(r.leads)}</td>
      <td class="num">${fmtNum(r.trial)}</td>
      <td class="num">${secondCell(total ? { ...r, cont: r.contAll } : r)}</td>
      <td class="num">${costCell(r)}${total && r.paidOnly && r.spend !== null && r.cont ? ' <small class="muted">במקורות הממומנים</small>' : ''}</td>
    </tr>${open ? `<tr class="cost-open"><td colspan="5">${detail(r)}</td></tr>` : ''}`;
  };
  const lp = rep.rows.find(r => r.id === 'lp');
  const cards = lp && (lp.leads || lp.spend) ? [lp] : [];
  root.innerHTML = `
    <section class="panel">
      <header class="panel__head"><div><h2>כמה עולה לקוחה</h2>
        <p class="muted">לקוחה שהמשיכה = הזמינה יותר משבוע אחד או סגרה מנוי</p></div>
        <div class="chips" role="tablist" aria-label="תקופה">
          ${RANGES.map(r => `<button class="chip ${ui.range === r.id ? 'is-on' : ''}" data-cost-range="${r.id}" role="tab" aria-selected="${ui.range === r.id}">${r.label}</button>`).join('')}
        </div></header>
      ${cards.length ? `<div class="cost-cards">${cards.map(simpleCard).join('')}</div>`
    : '<p class="muted">לא נכנסו לידים מדף הנחיתה בתקופה הזאת.</p>'}
    </section>
    ${lp ? adsPanel(lp) : ''}
    <details class="more-data" data-all ${ui.all ? 'open' : ''}>
    <summary>כל הפרטים</summary>
    <section class="panel">
      <header class="panel__head"><div><h2>לפי מקור</h2>
        <p class="muted">לחיצה על מקור פותחת את השלבים והמודעות שלו</p></div>
        <div class="cost-live">${spendLine(spend)}</div></header>
      <div class="toolbar">
        <label class="cost-date">מתאריך <input class="input input--sm" type="date" data-cost-from value="${esc(ui.range === 'custom' ? ui.from : '')}"></label>
        <label class="cost-date">עד <input class="input input--sm" type="date" data-cost-to value="${esc(ui.range === 'custom' ? ui.to : '')}"></label>
        <span class="toolbar__note muted">לפי התאריך שבו הליד נכנס</span>
      </div>
      ${rep.total.leads ? `<div class="table-wrap"><table class="table table--cost">
        <thead><tr><th>מקור</th><th class="num">לידים</th><th class="num">סגרו ניסיון</th>
          <th class="num">המשיכו לשבוע שני</th><th class="num">עלות ללקוחה שהמשיכה</th></tr></thead>
        <tbody>${rep.rows.map(r => line(r)).join('')}${line(paidTotal, true)}</tbody>
      </table></div>
      <p class="panel__note">לחיצה על מקור פותחת את כל השלבים, העלות בכל שלב והמודעות שלו. מי שקיבלה אוכל לפני פחות משבוע לא נספרת עדיין, לא כהמשך ולא כנשירה.</p>`
    : '<p class="muted">לא נכנסו לידים בתקופה הזאת.</p>'}
    </section>
    ${campaignsPanel(rep.campaigns)}
    ${intakePanel(rep.intake)}
    </details>`;

  const again = () => { keep(); render(root, state); };
  root.querySelectorAll('[data-cost-range]').forEach(b => b.addEventListener('click', () => { ui.range = b.dataset.costRange; again(); }));
  const custom = () => {
    ui.from = root.querySelector('[data-cost-from]').value;
    ui.to = root.querySelector('[data-cost-to]').value;
    ui.range = ui.from || ui.to ? 'custom' : 'all';
    again();
  };
  root.querySelector('[data-cost-from]').addEventListener('change', custom);
  root.querySelector('[data-cost-to]').addEventListener('change', custom);
  root.querySelector('[data-spend-refresh]')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    await store.loadAdSpend({ force: true });
  });
  root.querySelector('[data-all]').addEventListener('toggle', e => { ui.all = e.currentTarget.open; });
  root.querySelector('[data-campaigns]')?.addEventListener('toggle', e => { ui.campaigns = e.currentTarget.open; });
  root.querySelectorAll('[data-campaign]').forEach(box => box.addEventListener('change', () => {
    store.setCampaignOff(box.dataset.campaign, !box.checked);
  }));
  root.onclick = e => {
    const row = e.target.closest('[data-cost-row]');
    if (!row) return;
    ui.open = ui.open === row.dataset.costRow ? '' : row.dataset.costRow;
    render(root, state);
  };
}
