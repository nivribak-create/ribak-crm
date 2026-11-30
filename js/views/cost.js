// What a customer costs. One table, one row per door a lead came through:
// how many came, how many bought a first week, how many bought a second,
// and what each of those cost. Everything else waits behind a click.

import { costReport } from '../analytics.js';
import { esc, fmtNum, pct1, plural, isoDay, addDays, fmtDate } from '../util.js';
import { openModal, toast } from '../ui.js';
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

export function render(root, state) {
  const spend = store.getAdDays();
  const rep = costReport(state.leads, period(), spend.ads, store.getAds());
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
  root.innerHTML = `
    <section class="panel">
      <header class="panel__head"><div><h2>כמה עולה לקוחה</h2>
        <p class="muted">לכל מקור: כמה לידים נכנסו, כמה סגרו שבוע ניסיון, כמה המשיכו לשבוע שני, וכמה עלתה לקוחה שהמשיכה</p></div>
        <div><button class="btn btn--sm" data-spend-days>עדכון הוצאה ממטא</button>
          <p class="muted">${rep.spendTo ? `הוצאה מעודכנת עד ${esc(fmtDate(rep.spendTo))}` : 'ההוצאה עוד לא הוזנה'}</p></div></header>
      <div class="toolbar">
        <div class="chips" role="tablist" aria-label="תקופה">
          ${RANGES.map(r => `<button class="chip ${ui.range === r.id ? 'is-on' : ''}" data-cost-range="${r.id}" role="tab" aria-selected="${ui.range === r.id}">${r.label}</button>`).join('')}
        </div>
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
    ${intakePanel(rep.intake)}`;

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
  root.querySelector('[data-spend-days]').addEventListener('click', openSpendDays);
  root.onclick = e => {
    const row = e.target.closest('[data-cost-row]');
    if (!row) return;
    ui.open = ui.open === row.dataset.costRow ? '' : row.dataset.costRow;
    render(root, state);
  };
}

// The spend comes out of Meta as one figure per ad per day. It is pasted in
// here as a block rather than typed, because nobody should retype forty
// numbers: [{ "id": "…", "name": "…", "campaign": "…", "days": { "2026-11-16": 12.3 } }]
function openSpendDays() {
  const m = openModal({
    title: 'הוצאה ממטא לפי ימים',
    body: `
      <form class="form" id="spend-days-form">
        <p class="modal__text">כאן מדביקים את ההוצאה היומית של כל מודעה, כמו שהיא יוצאת ממטא. ימים שכבר שמורים מתעדכנים, והשאר נשארים.</p>
        <textarea class="input" name="block" rows="8" dir="ltr" required placeholder='[{"id":"120…","name":"B1 | …","campaign":"…","days":{"2026-11-16":12.3}}]'></textarea>
        <p class="form__error" data-error hidden></p>
      </form>`,
    footer: `<button class="btn" data-close>ביטול</button><button class="btn btn--primary" type="submit" form="spend-days-form">שמירה</button>`,
  });
  const form = m.el.querySelector('#spend-days-form');
  const fail = msg => { const p = form.querySelector('[data-error]'); p.textContent = msg; p.hidden = false; };
  form.addEventListener('submit', e => {
    e.preventDefault();
    let list;
    try { list = JSON.parse(form.block.value); } catch { fail('הטקסט שהודבק לא קריא. צריך להדביק את הבלוק כמו שהוא.'); return; }
    const saved = store.saveAdDays(list);
    if (!saved) { fail('לא נמצאה בבלוק אף מודעה עם הוצאה.'); return; }
    toast(`נשמרה הוצאה של ${shekel(saved.total)} ${plural(saved.count, 'למודעה אחת', `ל-${fmtNum(saved.count)} מודעות`)}`, 'good');
    m.close();
  });
}
