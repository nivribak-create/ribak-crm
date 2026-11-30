// Everything the dashboard shows is computed here from the raw leads.
// Analysis is cohort-based: a lead belongs to the period it was created in,
// so "conversion in the last 30 days" means "of leads that came in during
// the last 30 days, how many closed".

import { STAGES, stageIndex, LOST_REASONS, reasonLabel, SOURCES, everSubscribed, OUTCOMES, outcomeOf, DISQUALIFYING, viaMagnet, LEAD_SOURCES, leadSource, adSource, secondWeek, talkedTo, intakeOf, adInfo } from './model.js';
import { dayStart, addDays, daysBetween, pct1, nextDeadline, isoDay, isParked } from './util.js';

export const RANGES = [
  { id: '7',   label: '7 ימים',  days: 7 },
  { id: '30',  label: '30 ימים', days: 30 },
  { id: '90',  label: '90 ימים', days: 90 },
  { id: 'all', label: 'הכל',     days: null },
];

export function filterLeads(leads, { range = 'all', source = '' } = {}) {
  const r = RANGES.find(x => x.id === range) || RANGES[3];
  const from = r.days ? dayStart(addDays(new Date(), -(r.days - 1))) : null;
  return leads.filter(l => {
    if (from && new Date(l.createdAt) < from) return false;
    if (source && l.source !== source) return false;
    return true;
  });
}

// What a day of selling looked like, counted off the timeline rather than
// off the leads' current state — a lead that was called today and closed
// tomorrow belongs to both days.
export function dayReport(everyLead, date = new Date()) {
  const leads = everyLead.filter(l => !l.contactOnly);
  const day = isoDay(date);
  let dials = 0, fullCalls = 0, trialCloses = 0, subCloses = 0;
  // leads that arrived on this day, however they got in
  const arrived = leads.filter(l => isoDay(l.createdAt) === day).length;
  for (const l of leads) {
    const all = l.events.filter(e => !e.imported && isoDay(e.t) === day);
    if (!all.length) continue;
    // A lead moved forward and then dragged back the same day was a slip of
    // the hand or a test, not a day's work. Counting it would hand you a
    // close you never made and a target you would then miss tomorrow.
    const today = all.filter((e, i) => !(
      e.type === 'advanced'
      && all.slice(i + 1).some(x => x.type === 'moved' && stageIndex(x.stage) < stageIndex(e.stage))
    ));
    if (!today.length) continue;
    // one conversation per lead per day, however it was recorded
    const hadCall = today.some(e => e.type === 'script' || e.type === 'talked' || (e.type === 'advanced' && e.stage === 'pitched'));
    const noAnswer = today.filter(e => e.type === 'attempt').length;
    if (hadCall) fullCalls++;
    dials += noAnswer + (hadCall ? 1 : 0);
    trialCloses += today.filter(e => e.type === 'advanced' && e.stage === 'trial').length;
    subCloses += today.filter(e => e.type === 'advanced' && e.stage === 'subscribed').length;
  }
  return { arrived, dials, fullCalls, trialCloses, subCloses, closes: trialCloses + subCloses };
}

// cohort: 'magnet' – only the cold leads a gateway link brought in,
//         'warm'   – everyone else, 'all' (default) – both together.
const cohortOf = (leads, cohort) => (
  cohort === 'magnet' ? leads.filter(viaMagnet)
    : cohort === 'warm' ? leads.filter(l => !viaMagnet(l))
      : leads);

export function computeAnalytics(everyLead, filters = {}) {
  // A contact list is not a week of leads: counting it would put hundreds of
  // people into "arrived" and bury every conversion rate under them.
  const allLeads = cohortOf(everyLead.filter(l => !l.contactOnly), filters.cohort);
  const leads = filterLeads(allLeads, filters);
  const n = leads.length;
  const sold = leads.filter(everSubscribed).length;      // ever became a subscriber
  const won = leads.filter(l => l.status === 'won').length;   // still subscribed
  const churned = leads.filter(l => l.status === 'churned').length;
  const lost = leads.filter(l => l.status === 'lost').length;
  const active = leads.filter(l => l.status === 'active').length;
  const outcomes = OUTCOMES.map(o => ({ ...o, count: leads.filter(l => outcomeOf(l) === o.id).length }));

  // ---- funnel ----------------------------------------------------------
  const funnel = STAGES.map((s, i) => {
    const reached = leads.filter(l => stageIndex(l.stage) >= i);
    const advanced = reached.filter(l => stageIndex(l.stage) > i).length;
    const lostHere = reached.filter(l => (l.status === 'lost' || l.status === 'churned') && l.stage === s.id);
    const activeHere = reached.filter(l => l.status === 'active' && l.stage === s.id).length;
    const wonHere = reached.filter(l => everSubscribed(l) && l.stage === s.id).length;
    const reasons = countBy(lostHere, l => l.lostReason)
      .map(([id, count]) => ({ id, label: reasonLabel(id), count }))
      .sort((a, b) => b.count - a.count);
    return {
      stage: s, index: i,
      reached: reached.length, advanced, active: activeHere, lost: lostHere.length, won: wonHere,
      conv: pct1(advanced, reached.length),          // step conversion to the next stage
      convFromStart: pct1(reached.length, n),        // share of all leads that got here
      reasons,
    };
  });

  // ---- lost reasons (overall) ----------------------------------------
  const lostLeads = leads.filter(l => l.status === 'lost' || l.status === 'churned');
  const reasons = countBy(lostLeads, l => l.lostReason)
    .map(([id, count]) => {
      const def = LOST_REASONS.find(r => r.id === id);
      const lostAt = countBy(lostLeads.filter(l => l.lostReason === id), l => l.stage)
        .sort((a, b) => b[1] - a[1])[0];
      return { id, label: reasonLabel(id), count, share: pct1(count, lostLeads.length), from: def?.from || [], topStage: lostAt ? lostAt[0] : null };
    })
    .sort((a, b) => b.count - a.count);

  // ---- weekly cohorts ---------------------------------------------------
  const weekly = weeklyCohorts(leads, filters.range);

  // ---- sources ----------------------------------------------------------
  const sources = SOURCES.map(src => {
    const ls = leads.filter(l => l.source === src);
    const w = ls.filter(everSubscribed).length;
    const lo = ls.filter(l => l.status === 'lost').length;
    const trial = ls.filter(l => stageIndex(l.stage) >= stageIndex('trial')).length;
    return { source: src, total: ls.length, won: w, lost: lo, active: ls.length - w - lo, trial, conv: pct1(w, ls.length) };
  }).filter(s => s.total > 0).sort((a, b) => b.total - a.total);

  // Per influencer — the question is which collaboration actually produced
  // subscribers, not which one produced the most messages.
  const influencers = [...new Set(leads.map(l => l.influencer).filter(Boolean))].map(name => {
    const ls = leads.filter(l => l.influencer === name);
    const w = ls.filter(everSubscribed).length;
    const trial = ls.filter(l => stageIndex(l.stage) >= stageIndex('trial')).length;
    return { name, total: ls.length, trial, won: w, conv: pct1(w, ls.length) };
  }).sort((a, b) => b.total - a.total);

  // ---- time between stages ---------------------------------------------
  const stageDays = STAGES.slice(0, -1).map((s, i) => {
    const next = STAGES[i + 1];
    const samples = [];
    for (const l of leads) {
      const a = l.events.find(e => !e.imported && ((e.type === 'advanced' && e.stage === s.id) || (s.id === 'new' && (e.type === 'created' || e.type === 'imported'))));
      const b = l.events.find(e => !e.imported && e.type === 'advanced' && e.stage === next.id);
      if (a && b) samples.push(Math.max(0, (new Date(b.t) - new Date(a.t)) / 86400000));
    }
    const avg = samples.length ? samples.reduce((x, y) => x + y, 0) / samples.length : null;
    const med = samples.length ? median(samples) : null;
    return { from: s, to: next, n: samples.length, avgDays: avg, medianDays: med };
  });
  const wonSamples = leads.filter(everSubscribed).map(l => {
    const e = l.events.find(x => !x.imported && x.type === 'advanced' && x.stage === 'subscribed');
    return e ? (new Date(e.t) - new Date(l.createdAt)) / 86400000 : null;
  }).filter(x => x != null);
  const avgDaysToWin = wonSamples.length ? wonSamples.reduce((a, b) => a + b, 0) / wonSamples.length : null;

  // ---- unanswered attempts ---------------------------------------------
  const attemptEvents = leads.flatMap(l => l.events.filter(e => e.type === 'attempt').map(e => ({ ...e, lead: l })));
  const attemptsByStage = STAGES.map(s => ({ stage: s, count: attemptEvents.filter(e => e.stage === s.id).length }));
  const leadsWithAttempts = new Set(attemptEvents.map(e => e.lead.id)).size;

  // ---- follow-ups due (always across all active leads) -----------------
  const today = dayStart(new Date());
  const activeAll = allLeads.filter(l => l.status === 'active' && l.nextAt && !isParked(l));
  const due = {
    overdue: activeAll.filter(l => daysBetween(today, l.nextAt) < 0).length,
    today: activeAll.filter(l => daysBetween(today, l.nextAt) === 0).length,
    upcoming: activeAll.filter(l => daysBetween(today, l.nextAt) > 0).length,
  };

  const trialReached = funnel[stageIndex('trial')].reached;
  const pitched = funnel[stageIndex('pitched')].reached;
  const delivered = funnel[stageIndex('delivered')].reached;

  // The two conversions the business actually turns on: talking someone
  // into a first week, and turning that first week into a subscription.
  const sellTrial = { from: pitched, to: trialReached, pct: pct1(trialReached, pitched), lost: pitched - trialReached };
  // how far the whole intake gets: every lead that came in against those
  // that paid for a first week
  // A wrong number, a duplicate, an influencer filed by mistake or someone
  // outside the delivery area was never a sale that could have happened —
  // counting them as failures understates how well the selling works.
  const disqualified = leads.filter(l => l.status === 'lost' && DISQUALIFYING.has(l.lostReason)).length;
  const qualified = n - disqualified;
  const toTrial = {
    from: qualified, to: trialReached, pct: pct1(trialReached, qualified),
    lost: qualified - trialReached, disqualified,
  };
  const sellSub = { from: delivered, to: sold, pct: pct1(sold, delivered), lost: delivered - sold };

  // Where the most people are actually falling out — in people, not
  // percentages, because that is the hole worth plugging first.
  const leak = [...funnel].filter(f => f.lost > 0).sort((a, b) => b.lost - a.lost)[0] || null;
  const topReason = reasons[0] || null;

  // This week's clock. Orders close Wednesday 23:00; whoever got food last
  // Sunday has until then to become a subscriber.
  // Somebody parked for a later week is not this week's work, so they are
  // left out of every count here.
  const working = allLeads.filter(l => l.status === 'active' && !isParked(l));
  const week = {
    deadline: nextDeadline(),
    toConvert: working.filter(l => ['delivered', 'repeat'].includes(l.stage)).length,
    toCall: working.filter(l => l.stage === 'new').length,
    waitingDelivery: working.filter(l => l.stage === 'trial').length,
    parked: allLeads.filter(l => l.status === 'active' && isParked(l)).length,
  };
  return {
    today: dayReport(allLeads, new Date()),
    yesterday: dayReport(allLeads, addDays(new Date(), -1)),
    leads, total: n, sold, won, churned, lost, active, outcomes,
    convTotal: pct1(sold, qualified),
    convTrial: pct1(sold, trialReached),
    churnRate: pct1(churned, sold),
    trialReached,
    sellTrial, sellSub, toTrial, leak, topReason, week,
    funnel, reasons, weekly, sources, influencers, stageDays, avgDaysToWin,
    attempts: { total: attemptEvents.length, byStage: attemptsByStage, leads: leadsWithAttempts },
    due,
  };
}

function weeklyCohorts(leads, range) {
  const r = RANGES.find(x => x.id === range);
  const weeks = r?.days ? Math.max(4, Math.ceil(r.days / 7)) : 16;
  const today = dayStart(new Date());
  // Israeli week starts Sunday; JS getDay() is 0 on Sunday already.
  const thisWeekStart = addDays(today, -today.getDay());
  const buckets = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(thisWeekStart, -7 * i);
    const end = addDays(start, 7);
    const ls = leads.filter(l => { const d = new Date(l.createdAt); return d >= start && d < end; });
    const w = ls.filter(everSubscribed).length;
    const lo = ls.filter(l => l.status === 'lost').length;
    buckets.push({ start, end, total: ls.length, won: w, lost: lo, active: ls.length - w - lo });
  }
  return buckets;
}

function countBy(arr, fn) {
  const m = new Map();
  for (const x of arr) { const k = fn(x) ?? 'other'; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()];
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---- what a customer costs ------------------------------------------------
// One row per door a lead came through, and under it one per ad. A lead is
// counted in the period it arrived in, and money in the period it was spent
// in, so the two can be divided. `days` is store.getAdDays().ads.
const emptyRow = () => ({ leads: 0, disq: 0, answered: 0, pitched: 0, trial: 0, delivered: 0, cont: 0, subs: 0, early: 0, known: 0, occasional: 0, spend: null });
function countLead(r, l, now) {
  r.leads++;
  if (l.status === 'lost' && DISQUALIFYING.has(l.lostReason)) r.disq++;
  if (talkedTo(l)) r.answered++;
  if (stageIndex(l.stage) >= stageIndex('pitched')) r.pitched++;
  const second = secondWeek(l, now);
  if (!second) return;
  r.trial++;
  if (stageIndex(l.stage) >= stageIndex('delivered')) r.delivered++;
  if (everSubscribed(l) || l.stage === 'subscribed') r.subs++;
  if (second === 'early') { r.early++; return; }
  r.known++;
  if (second === 'yes') r.cont++;
  else if (l.status === 'occasional') r.occasional++;
}
const addSpend = (r, n) => { r.spend = Math.round(((r.spend || 0) + n) * 100) / 100; };

export function costReport(everyLead, { from = '', to = '' } = {}, days = {}, names = {}, off = [], now = Date.now()) {
  const inRange = day => (!from || day >= from) && (!to || day <= to);
  const leads = everyLead.filter(l => !l.contactOnly && inRange(isoDay(l.createdAt)));
  const rows = LEAD_SOURCES.map(s => ({ ...s, ...emptyRow(), ads: new Map() }));
  const byId = Object.fromEntries(rows.map(r => [r.id, r]));
  const total = { id: 'total', label: 'סה"כ', ...emptyRow() };
  const adRow = (src, id, label) => {
    if (!src.ads.has(id)) src.ads.set(id, { id, label, ...emptyRow() });
    return src.ads.get(id);
  };
  for (const l of leads) {
    const src = byId[leadSource(l)];
    countLead(src, l, now);
    countLead(total, l, now);
    if (src.id !== 'lp' && src.id !== 'dm') continue;
    const ad = adInfo(l.adId, names, l.adNames);
    countLead(adRow(src, l.adId || '', !ad ? 'בלי מזהה מודעה' : ad.code ? `${ad.code} · ${ad.videoName}` : ad.label), l, now);
  }
  // Every campaign that spent in the period is listed, counted or not, so
  // that one which has nothing to do with customers can be switched off.
  // With no start date the money still starts where the leads do: what was
  // spent before the first lead here was ever recorded bought none of them.
  const firstLead = leads.reduce((min, l) => (isoDay(l.createdAt) < min ? isoDay(l.createdAt) : min), '9999');
  const spent = day => inRange(day) && (from || day >= firstLead);
  const campaigns = new Map();
  for (const [id, ad] of Object.entries(days || {})) {
    let sum = 0;
    for (const [day, v] of Object.entries(ad.days || {})) if (spent(day)) sum += Number(v) || 0;
    if (!sum) continue;
    const name = String(ad.campaign || '').trim() || 'בלי שם';
    const c = campaigns.get(name) || { name, spend: 0, off: off.includes(name) };
    c.spend = Math.round((c.spend + sum) * 100) / 100;
    campaigns.set(name, c);
    if (c.off) continue;
    const src = byId[adSource(id, ad)];
    const info = adInfo(id, names);
    const short = String(ad.name || '').split('|').map(x => x.trim()).filter(Boolean);
    const label = info && info.code ? `${info.code} · ${info.videoName}`
      : short.length > 1 ? `${short[0]} · ${short[short.length - 1]}` : short[0] || id;
    addSpend(adRow(src, id, label), sum);
    addSpend(src, sum);
    addSpend(total, sum);
  }
  for (const r of rows) {
    r.ads = [...r.ads.values()].sort((a, b) => (b.spend || 0) - (a.spend || 0) || b.leads - a.leads);
  }

  // Which answers on the landing page go with a customer who buys: every
  // question that arrived, and what became of the leads behind each answer.
  const questions = new Map();
  for (const l of leads) {
    for (const [q, answer] of intakeOf(l)) {
      if (!questions.has(q)) questions.set(q, new Map());
      const answers = questions.get(q);
      if (!answers.has(answer)) answers.set(answer, { answer, ...emptyRow() });
      countLead(answers.get(answer), l, now);
    }
  }
  const intake = [...questions.entries()].map(([question, answers]) => ({
    question, answers: [...answers.values()].sort((a, b) => b.leads - a.leads),
  }));
  return { rows, total, intake, campaigns: [...campaigns.values()].sort((a, b) => b.spend - a.spend) };
}
