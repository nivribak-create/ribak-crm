// Pipeline definition: the six stages a Ribak lead really passes through,
// and every negative outcome that can take it out of the pipeline.
//
// The rhythm behind these stages: orders close Wednesday 23:00, food is
// delivered Sunday morning, and the subscription call happens Tuesday —
// so a lead that closes after Wednesday night waits a full extra week.

import { sundayOf, deliverySundayFor, isoDay, addDays } from './util.js';

export const STAGES = [
  { id: 'new',        label: 'ליד חדש',              short: 'חדש',      done: 'ליד חדש נכנס',       action: null },
  { id: 'followup',   label: 'פולואפ – קיבל שיחה ולא ענה', short: 'פולואפ', done: 'עבר לפולואפ',    action: 'לא ענה לשיחה' },
  { id: 'pitched',    label: 'בוצעה שיחת מכירה',     short: 'שיחת מכירה', done: 'בוצעה שיחת מכירה', action: 'ביצעתי שיחת מכירה' },
  { id: 'trial',      label: 'סגר שבוע ניסיון',      short: 'ניסיון',   done: 'נסגר שבוע ניסיון',   action: 'סגר שבוע ניסיון' },
  { id: 'delivered',  label: 'קיבל את המשלוח',       short: 'קיבל אוכל', done: 'קיבל את המשלוח',    action: 'קיבל את המשלוח' },
  { id: 'repeat',     label: 'הזמין שבוע נוסף',      short: 'שבוע נוסף', done: 'הזמין שבוע נוסף',   action: 'הזמין שבוע נוסף' },
  { id: 'subscribed', label: 'מנוי פעיל',            short: 'מנוי',     done: 'נסגר מנוי',          action: 'סגר מנוי' },
];

export const STAGE_BY_ID = Object.fromEntries(STAGES.map(s => [s.id, s]));
export const stageIndex = id => STAGES.findIndex(s => s.id === id);
export const nextStage = id => STAGES[stageIndex(id) + 1] || null;
export const FINAL_STAGE = STAGES[STAGES.length - 1].id;

// Stage ids used before the pipeline was rebuilt around the real flow.
// Follow-up was demoted from a stage to an action, so those leads land on
// the sales call they had already been through.
// 'whatsapp' and 'contacted' both meant contact had been attempted without
// a sales call happening — which is what follow-up now means.
export const LEGACY_STAGES = { whatsapp: 'followup', contacted: 'followup', call: 'pitched' };

// Each reason is the "negative" of a step. `from` lists the stages a lead
// can be standing on when the reason applies, so the lost dialog shows the
// relevant ones first. The wording comes from what customers actually say.
export const LOST_REASONS = [
  { id: 'no_answer',     label: 'לא ענה אחרי כמה ניסיונות',      from: ['new', 'followup', 'pitched', 'trial', 'delivered', 'repeat'] },
  { id: 'invalid',       label: 'מספר לא תקין',                  from: ['new', 'followup'] },
  { id: 'irrelevant',    label: 'לא רלוונטי / ליד כפול',         from: ['new', 'followup'] },
  { id: 'out_of_area',   label: 'מחוץ לאזור החלוקה',             from: ['new', 'followup', 'pitched'] },
  { id: 'price',         label: 'יקר לי',                        from: ['pitched', 'delivered', 'repeat', 'subscribed'] },
  { id: 'thinking',      label: 'אמר שיחשוב ולא חזר',            from: ['pitched'] },
  { id: 'delivery_time', label: 'זמני המשלוח לא מתאימים',        from: ['pitched'] },
  { id: 'food_type',     label: 'סוג האוכל לא מתאים לו',         from: ['pitched'] },
  { id: 'taste',         label: 'לא אהב את הטעם',                from: ['delivered', 'repeat', 'subscribed'] },
  { id: 'variety',       label: 'מגוון קטן מדי',                 from: ['delivered', 'repeat', 'subscribed'] },
  { id: 'no_need',       label: 'אין לו צורך',                   from: ['delivered', 'repeat', 'subscribed'] },
  { id: 'paused',        label: 'הפסקה זמנית / חופשה',           from: ['repeat', 'subscribed'] },
  { id: 'other',         label: 'סיבה אחרת',                     from: [] },
];

export const REASON_BY_ID = Object.fromEntries(LOST_REASONS.map(r => [r.id, r]));
export const reasonLabel = id => (REASON_BY_ID[id] || REASON_BY_ID.other).label;

// Reasons that mean "never really entered the funnel" — they say nothing
// about how well the selling works, so the funnel report sets them aside.
export const DISQUALIFYING = new Set(['invalid', 'irrelevant', 'out_of_area']);

// Someone who filled in a form behind an influencer's link is a cold lead:
// they never asked about the food, they wanted whatever the link promised,
// and nobody has spoken to them. Mixing them in with people who came asking
// makes both numbers lie, so they are counted apart.
// Leads that came in before the server started stamping `via` are
// recognised by the consent line only the gateway writes.
// Everything a lead arrives with — the note an automation attaches about
// what was written or whether marketing was agreed to — carries the moment
// it was created, and none of it is something you did. Only what happened
// after that counts as the lead having been worked.
export function lastAction(l) {
  const events = l.events || [];
  const born = events.find(e => e.type === 'created' || e.type === 'imported');
  const t0 = born ? new Date(born.t).getTime() : 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'created' || e.type === 'imported' || e.type === 'meta') continue;
    if (new Date(e.t).getTime() - t0 <= 1000) continue;
    return e;
  }
  return null;
}
export const untouched = l => l.status === 'active' && !lastAction(l);

// You spoke to this person — whether it turned into a pitch or ended with
// "wrong number". Separate from having pitched, because a lead you ruled
// out on the phone should count as work done without counting as a sales
// call you failed to close.
export const talkedTo = l => (l.events || []).some(e => e.type === 'talked')
  || stageIndex(l.stage) >= stageIndex('pitched');

// Which Sunday's delivery this lead belongs to. Read off the timeline
// rather than stored, so it is right for every lead already in the system:
// the week food actually went out, or — for someone who has just bought and
// is waiting — the week it is going to.
// `deliveryWeek` on the lead overrides it, for the times a card was moved
// days late and the dates no longer line up.
export function deliveryWeek(l) {
  if (l.deliveryWeek) return l.deliveryWeek;
  const events = l.events || [];
  const got = events.filter(e => e.type === 'advanced' && e.stage === 'delivered').pop();
  if (got) return sundayOf(got.t);
  // Someone who signed up for the subscription on the sales call itself
  // never had a trial week: their first food goes out after that call.
  const sold = events.filter(e => e.type === 'advanced' && e.stage === 'trial').pop()
    || events.find(e => e.type === 'advanced' && e.stage === 'subscribed');
  if (sold && stageIndex(l.stage) >= stageIndex('trial')) return deliverySundayFor(new Date(sold.t));
  return null;
}

// The Sunday you are selling them a subscription for: the week after the
// one they got food in.
export const subscriptionWeek = l => {
  const w = deliveryWeek(l);
  return w ? isoDay(addDays(new Date(`${w}T00:00:00`), 7)) : null;
};

// A cold lead stays on its own board only while it is still being sold to.
// From the trial week on, the work is the same as for anyone who called
// asking — a delivery on Sunday, a conversion call on Tuesday — so it joins
// the main board rather than splitting that routine across two screens.
export const onColdBoard = l => viaMagnet(l) && stageIndex(l.stage) < stageIndex('trial');

// Ad names carry their whole filing system — "07 | W7 | פרק 5 | לא עשיר
// בחלבון" — and only the two ends of that are worth reading on a card.
export function adLabel(ad) {
  if (!ad || !ad.ad) return '';
  const parts = String(ad.ad).split('|').map(x => x.trim()).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  return `${parts[0]} · ${parts[parts.length - 1]}`;
}

// ---- the landing page against the DM bot --------------------------------
// The same four videos run twice: once sending people to the landing page
// (B) and once into a DM with the bot (A). Meta hands a lead an ad id and
// nothing else, so this table is what turns the id into an arm and a video.
export const AD_ARMS = [
  { id: 'lp', letter: 'B', label: 'דף נחיתה' },
  { id: 'dm', letter: 'A', label: 'DM' },
];
// Each video was made by a content creator, and which of them brings paying
// customers is as much the question as which arm does.
export const AD_VIDEOS = [
  { n: 1, name: 'הכל מוכן לי', creator: 'מיקה שיין' },
  { n: 2, name: 'כל האוכל לכל השבוע', creator: 'מיקה שיין' },
  { n: 3, name: 'למדוד חלבון וקלוריות', creator: 'גליה סמסון' },
  { n: 4, name: 'ארוחות מאוזנות', creator: 'גליה סמסון' },
  // Added on 17.11, on the landing-page arm only.
  { n: 5, name: 'חוסך זמן וכאב ראש', creator: 'מיקה שיין' },
];
const TEST_ADS = {
  '120253935192800236': ['lp', 1],
  '120253935180300236': ['lp', 2],
  '120253935195690236': ['lp', 3],
  '120253935197110236': ['lp', 4],
  '120253961397240236': ['lp', 5],
  '120253935152190236': ['dm', 1],
  '120253935157190236': ['dm', 2],
  '120253935157530236': ['dm', 3],
  '120253935158430236': ['dm', 4],
  '120253961390790236': ['dm', 5],
};
// Paused before the test began. A lead carrying one of these was paid for,
// but belongs to neither arm and is not a surprise worth flagging.
const RETIRED_ADS = new Set([
  '120253935160200236', '120253935168740236', '120253935170270236', '120253935172290236',
]);

// Everything worth saying about the ad behind a lead. `names` is the list
// loaded from Meta for ads outside the test, and `own` is the name the lead
// itself arrived with, when its sender knew it. An id with no name anywhere
// is the one case that needs a person: it comes back with known:false.
export function adInfo(adId, names = {}, own = null) {
  const id = String(adId || '');
  if (!id) return null;
  const named = names[id] || own || {};
  const base = { id, code: '', arm: '', armLabel: '', video: 0, videoName: '', creator: '', retired: false, known: true,
    campaign: named.campaign || '', adset: named.adset || '' };
  const test = TEST_ADS[id];
  if (test) {
    const arm = AD_ARMS.find(a => a.id === test[0]);
    const video = AD_VIDEOS.find(v => v.n === test[1]);
    const code = `${arm.letter}${video.n}`;
    return { ...base, code, arm: arm.id, armLabel: arm.label, video: video.n, videoName: video.name, creator: video.creator, label: code };
  }
  if (RETIRED_ADS.has(id)) return { ...base, retired: true, label: 'מודעה ישנה' };
  const label = adLabel(named);
  return { ...base, known: Boolean(label), label: label || 'לא מזוהה' };
}

// The eight test ads in reading order: the landing-page arm, then the DM arm.
// A video does not have to run on both arms, so a missing pair is skipped.
export const testAds = () => AD_ARMS.flatMap(a => AD_VIDEOS.map(v =>
  adInfo(Object.keys(TEST_ADS).find(id => TEST_ADS[id][0] === a.id && TEST_ADS[id][1] === v.n)))).filter(Boolean);
// ---- where a lead came from, for counting what a customer costs ----------
// Four doors, and each lead belongs to exactly one. An influencer's link is
// checked first: the magnet form posts through the landing page's door too.
export const LEAD_SOURCES = [
  { id: 'lp', label: 'דף נחיתה' },
  { id: 'dm', label: 'הודעות באינסטגרם' },
  { id: 'infl', label: 'משפיענים' },
  { id: 'other', label: 'אחר' },
];
export function leadSource(l) {
  if (String(l.influencer || '').trim() || viaMagnet(l) || l.source === INFLUENCER_SOURCE) return 'infl';
  if (/^דף נחיתה/.test(String(l.notes || '').trim()) || (TEST_ADS[l.adId] || [])[0] === 'lp') return 'lp';
  return l.source === SOURCES[0] ? 'dm' : 'other';
}
// The same split for money: an ad pays for the landing page when its own
// name or its campaign's says so, and for Instagram messages otherwise.
export const adSource = (id, ad = {}) => ((TEST_ADS[id] || [])[0] === 'lp'
  || /דף נחיתה/.test(`${ad.name || ''} ${ad.campaign || ''}`) ? 'lp' : 'dm');

// Bought again after the first week: moved on to "another week", or has an
// order on the timeline. A yes pressed in a link is only a hand raised
// until someone closed it.
export const continued = l => stageIndex(l.stage) >= stageIndex('repeat')
  || (l.events || []).some(e => e.type === 'ordered' && !e.imported
    && (e.via !== 'link' || (l.events || []).some(c => c.type === 'confirmed' && c.t >= e.t)));

// Did a first week turn into a second? 'yes', 'no', or 'early' — someone
// whose food arrived less than a week ago has not had the chance to order
// again, and counting her as a customer who left would be a lie.
export function secondWeek(l, now = Date.now()) {
  if (stageIndex(l.stage) < stageIndex('trial')) return null;
  if (continued(l)) return 'yes';
  if (l.status !== 'active') return 'no';
  const w = deliveryWeek(l);
  return w && now >= new Date(`${w}T00:00:00`).getTime() + 7 * 86400000 ? 'no' : 'early';
}

// What the landing page asks before the call arrives inside the lead's
// note: "דף נחיתה · אזור: השרון · בתפריט תזונה: כן · …". Read into pairs.
export function parseIntake(notes) {
  const s = String(notes || '').trim();
  if (!/^דף נחיתה/.test(s)) return [];
  return s.split(/\s*·\s*/).slice(1).map(p => {
    const i = p.indexOf(':');
    return i > 0 ? [p.slice(0, i).trim().slice(0, 60), p.slice(i + 1).trim().slice(0, 60)] : null;
  }).filter(a => a && a[0] && a[1]).slice(0, 12);
}
export const intakeOf = l => (Array.isArray(l.intake) && l.intake.length ? l.intake : parseIntake(l.notes));

// ---- payments ------------------------------------------------------------
// A payment is a line on the timeline like everything else. Closing a trial
// week is itself a payment, so a customer counts as paying from that step on
// even when nobody typed in the amount.
export const payments = l => (l.events || []).filter(e => e.type === 'paid');
export const paidTotal = l => payments(l).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
export const isPaying = l => payments(l).length > 0 || stageIndex(l.stage) >= stageIndex('trial');
// The steps where money changes hands, so that is when the amount is asked.
export const MONEY_STAGES = ['trial', 'repeat', 'subscribed'];

// ---- message rounds to the people who order now and then ---------------
// One rule carries the whole rhythm: nobody hears from you twice inside two
// weeks. A round simply takes the people who have waited longest, so sending
// fifty at a time spreads the list out by itself.
export const ROUND_GAP_DAYS = 14;
const lastOf = (l, type) => (l.events || []).filter(e => e.type === type).pop() || null;
export const lastNudge = l => lastOf(l, 'nudged');
export const lastOrder = l => lastOf(l, 'ordered');
// What came back after the last message, if anything: an order, a "not this
// time", or a request to stop. Nothing at all means they did not answer.
export function roundAnswer(l) {
  const n = lastNudge(l);
  if (!n) return null;
  return (l.events || []).filter(e => ['ordered', 'declined', 'optout'].includes(e.type) && e.t > n.t).pop() || null;
}
export const inRounds = l => l.status === 'occasional' && !l.noMarketing;
// Pressed "yes" in a round message, and nobody has closed the order with
// them yet. A yes in a link is a hand raised, not a sale: it needs one
// WhatsApp back, and until then it is the most urgent card on the board.
export function awaitingCallback(l, now = Date.now()) {
  if (l.status !== 'occasional') return null;
  const o = lastOrder(l);
  if (!o || o.via !== 'link') return null;
  if (o.week && o.week < sundayOf(new Date(now))) return null;
  return (l.events || []).some(e => e.type === 'confirmed' && e.t >= o.t) ? null : o;
}
export function dueForRound(l, now = Date.now()) {
  if (!inRounds(l)) return false;
  const n = lastNudge(l);
  if (n && now - new Date(n.t).getTime() < ROUND_GAP_DAYS * 86400000) return false;
  const o = lastOrder(l);
  return !(o && o.week && o.week >= sundayOf(new Date(now)));
}
// A phone book's "אור לקוח" or "רוני שבוע ניסיון" must not become "היי אור
// לקוח": the first word is the name, the rest was a note to self.
export const firstName = name => String(name || '')
  .replace(/לקוחה?|שבוע ניסיון|ניסיון|מנוי/g, ' ').trim().split(/\s+/)[0] || '';

// Every time the phone was picked up for this lead — answered or not.
const CALL_EVENTS = new Set(['attempt', 'talked', 'script']);
export const calledAt = l => (l.events || [])
  .filter(e => CALL_EVENTS.has(e.type) || (e.type === 'advanced' && e.stage === 'pitched'))
  .map(e => e.t);

const MAGNET_NOTE = /^(אישר\/ה קבלת תכנים שיווקיים|לא סימן\/ה הסכמה)/;
export const viaMagnet = l => l.via === 'magnet'
  || (Boolean(String(l.influencer || '').trim())
      && (l.events || []).some(e => e.type === 'note' && MAGNET_NOTE.test(e.text || '')));

export const LEGACY_REASONS = {
  wa_no_reply: 'no_answer', call_no_answer: 'no_answer', fu_no_answer: 'no_answer',
  call_not_int: 'thinking', fu_not_int: 'thinking', trial_no_close: 'price',
  trial_no_show: 'no_answer', trial_cancel: 'no_need', sub_no_close: 'price', fit: 'price',
};

// Both Instagram routes are tracked apart: paid is spend you control,
// influencers are waves of exposure you only partly control.
export const SOURCES = [
  'אינסטגרם – ממומן',
  'אינסטגרם – משפיען',
  'המלצה',
  'אתר',
  'וואטסאפ',
  'אחר',
  'לא ידוע',
];
export const INFLUENCER_SOURCE = 'אינסטגרם – משפיען';
export const UNKNOWN_SOURCE = 'לא ידוע';

export const LEGACY_SOURCES = {
  'אינסטגרם': 'אינסטגרם – ממומן',
  'פייסבוק': 'אחר',
  'גוגל': 'אחר',
  'אתר אינטרנט': 'אתר',
  'הגיע למקום': 'אחר',
};

export const STATUS = {
  active:  { id: 'active',  label: 'בטיפול' },
  won:     { id: 'won',     label: 'מנוי פעיל' },
  churned: { id: 'churned', label: 'היה מנוי והפסיק' },
  lost:    { id: 'lost',    label: 'אבד' },
  // Liked the food, buys now and then, will not commit to a week every
  // week. Not a subscriber and not a loss — counting them as either makes
  // the numbers lie, and leaving them in the board makes it noisy.
  occasional: { id: 'occasional', label: 'מזמין מדי פעם' },
};
export const STATUSES = Object.keys(STATUS);

// A lead that reached "subscribed" was sold successfully even if the
// subscription later stopped — selling and retention are different
// questions, and the funnel must not confuse them.
export const everSubscribed = l => l.status === 'won' || l.status === 'churned';

// The outcome groups the pipeline can't express on its own: they cut across
// stage and status to answer "what actually became of this customer".
export const OUTCOMES = [
  { id: 'open',        label: 'עדיין בטיפול',              test: l => l.status === 'active' },

  { id: 'subscriber',  label: 'מנוי פעיל',                 test: l => l.status === 'won' },
  { id: 'churned',     label: 'היה מנוי והפסיק',           test: l => l.status === 'churned' },
  { id: 'occasional',  label: 'מזמין מדי פעם',              test: l => l.status === 'occasional' },
  { id: 'repeat_only', label: 'הזמין שוב אבל בלי מנוי',    test: l => l.stage === 'repeat' && l.status === 'lost' },
  { id: 'trial_only',  label: 'ניסה שבוע ולא המשיך',       test: l => ['trial', 'delivered'].includes(l.stage) && l.status === 'lost' },
  { id: 'never_paid',  label: 'אבד לפני שבוע הניסיון',     test: l => ['new', 'followup', 'pitched'].includes(l.stage) && l.status === 'lost' },
];
export const OUTCOME_BY_ID = Object.fromEntries(OUTCOMES.map(o => [o.id, o]));
export const outcomeOf = l => OUTCOMES.find(o => o.test(l))?.id || 'open';

// Influencer partnerships run their own little pipeline, separate from the
// customer one: who we want to work with, who we already approached, and
// who is actually sending people.
export const INFLUENCER_STATUSES = [
  { id: 'wishlist', label: 'רוצה לפנות',        short: 'רוצה לפנות' },
  { id: 'reached',  label: 'פניתי, אין תשובה',  short: 'פניתי' },
  { id: 'talking',  label: 'בשיחות',            short: 'בשיחות' },
  { id: 'active',   label: 'שיתוף פעולה פעיל',  short: 'פעיל' },
  { id: 'done',     label: 'הסתיים',            short: 'הסתיים' },
  { id: 'rejected', label: 'לא יצא לפועל',      short: 'לא יצא' },
];
export const INFLUENCER_STATUS_BY_ID = Object.fromEntries(INFLUENCER_STATUSES.map(s => [s.id, s]));

// Some contacts were never customers — a collaboration was discussed and
// somebody wrote that next to the name.
export const COLLAB_RE = /שת["'׳״]?פ|שיתוף\s*פעולה|משפיע|קולאב|collab|influencer|ambassador|ברטר/i;
export const looksLikeCollab = l => COLLAB_RE.test(`${l.name} ${l.notes}`);

// A first guess at an Instagram handle, from whatever name we have.
export const handleFrom = name => String(name || '')
  .replace(COLLAB_RE, '')
  .replace(/[^\p{L}\p{N}_.]+/gu, '_')
  .replace(/^_+|_+$/g, '')
  .slice(0, 30)
  .toLowerCase();

export const EVENT_LABELS = {
  created:  'ליד נכנס למערכת',
  advanced: 'התקדם לשלב',
  lost:     'סומן כאבוד',
  restored: 'הוחזר לפייפליין',
  moved:    'הועבר לשלב',
  churned:  'המנוי הופסק',
  attempt:  'ניסיון ללא מענה',
  note:     'הערה',
  edited:   'פרטים עודכנו',
  imported: 'יובא מרשימה',
  script:   'תסריט שיחה',
  talked:   'שיחה טלפונית',
  occasional: 'עבר למזמינים מדי פעם',
  nudged:   'נשלחה הודעת סבב',
  ordered:  'הזמין משלוח',
  declined: 'ענה: לא הפעם',
  optout:   'ביקש הסרה מהודעות',
  meta:     'נשלח לפייסבוק',
  paid:     'תשלום',
  confirmed: 'ההזמנה נסגרה איתו',
  winback:  'החזרת לקוח',
};

// ---- bringing past customers back ---------------------------------------
// A list of customers who stopped, each with what they used to buy, waits in
// its own column until someone calls them and they either come back or say
// no. It sits beside whatever stage and status the lead already has, so
// adding someone to the list never rewrites their history.
export const winbackOpen = l => Boolean(l.winback && !l.winback.done);
const WINBACK_ORDER = { 'חוזר': 0, '1': 1, '2': 2, '3': 3 };
export const winbackRank = l => (WINBACK_ORDER[l.winback?.priority] ?? 4);
