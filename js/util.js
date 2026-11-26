export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const nowIso = () => new Date().toISOString();

export const dayStart = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const daysBetween = (a, b) => Math.round((dayStart(b) - dayStart(a)) / 86400000);

// yyyy-mm-dd in local time (what <input type="date"> speaks)
export const isoDay = d => {
  const x = new Date(d);
  const p = n => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
};
export const todayIso = () => isoDay(new Date());

const dShort = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'short' });
const dLong  = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' });
const dTime  = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nf     = new Intl.NumberFormat('he-IL');

export const fmtDate = iso => iso ? dShort.format(new Date(iso)) : '';
export const fmtDateLong = iso => iso ? dLong.format(new Date(iso)) : '';
export const fmtDateTime = iso => iso ? dTime.format(new Date(iso)) : '';
export const fmtNum = n => nf.format(n ?? 0);
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const pct1 = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export const relDays = iso => {
  if (!iso) return '';
  const d = daysBetween(iso, new Date());
  if (d <= 0) return 'היום';
  if (d === 1) return 'אתמול';
  return `לפני ${d} ימים`;
};

export const dueLabel = iso => {
  if (!iso) return '';
  const d = daysBetween(new Date(), iso);
  if (d === 0) return 'היום';
  if (d === 1) return 'מחר';
  if (d === -1) return 'אתמול';
  if (d < 0) return `באיחור ${-d} ימים`;
  return `בעוד ${d} ימים`;
};

// Numbers arrive pasted from WhatsApp and the iPhone contacts app, which
// wrap them in invisible directional marks. Strip those, and everything
// else that is not a digit, so the stored value is just the number.
export const cleanPhone = p => String(p || '')
  .replace(/[\u200e\u200f\u2066-\u2069\u202a-\u202e]/g, '')
  .trim();

export const normPhone = p => String(p || '').replace(/\D/g, '');

// An Israeli mobile is 05x followed by seven digits. Landlines and a few
// other shapes are allowed through with a warning rather than a refusal,
// because there is always an exception.
export const phoneProblem = raw => {
  const d = normPhone(raw);
  if (!d) return 'לא הוזן מספר';
  if (d.length < 9) return `רק ${d.length} ספרות – מספר קצר מדי`;
  if (d.length > 10) return `${d.length} ספרות – מספר ארוך מדי`;
  if (d.startsWith('05') && d.length !== 10) return `מספר נייד צריך 10 ספרות, יש ${d.length}`;
  if (!d.startsWith('0')) return 'מספר ישראלי מתחיל ב-0';
  if (!/^05/.test(d)) return 'לא נראה כמו מספר נייד';
  return null;
};
export const fmtPhone = p => {
  const d = normPhone(p);
  if (d.length === 10 && d.startsWith('05')) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return p || '';
};
export const waLink = p => {
  let d = normPhone(p);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  return `https://wa.me/${d}`;
};
export const telLink = p => `tel:${normPhone(p)}`;

export const plural = (n, one, many) => (n === 1 ? one : many);

// A 'yyyy-mm-dd' value means that day where the user is, not UTC.
export const parseDay = iso => (iso ? new Date(`${iso}T00:00:00`) : null);

// The week runs Sunday to Saturday, which is how the delivery week works
// here too.
export function endOfWeek(from = new Date()) {
  const end = addDays(dayStart(from), 6 - dayStart(from).getDay());
  end.setHours(23, 59, 59, 999);
  return end;
}

// Somebody to come back to after this week is over is parked out of the
// way until then, rather than sitting in a column pretending to be work.
export const isParked = lead =>
  lead.status === 'active' && Boolean(lead.nextAt) && parseDay(lead.nextAt) > endOfWeek();

// A lead you decided to come back to on a later day is not today's work.
// The board is the list of people to call now, so it keeps it out until the
// day comes round — anything overdue or due today stays where it is.
export const dueLater = lead =>
  lead.status === 'active' && Boolean(lead.nextAt) && daysBetween(new Date(), lead.nextAt) > 0;

// ---- the weekly rhythm -------------------------------------------------
// Orders close Wednesday 23:00; whatever is in by then is delivered the
// following Sunday morning. Everything about urgency hangs off these two.
export const ORDER_DEADLINE_DAY = 3;   // Wednesday
export const ORDER_DEADLINE_HOUR = 23;

// A call nobody picked up is tried again the next day. From Wednesday
// evening the week is as good as closed, so chasing someone on Thursday
// sells nothing: the next try waits for Sunday, when a new week opens.
export const RETRY_CUTOFF_HOUR = 19;
export function retryDay(from = new Date()) {
  const d = new Date(from), day = d.getDay();
  const late = day > ORDER_DEADLINE_DAY || (day === ORDER_DEADLINE_DAY && d.getHours() >= RETRY_CUTOFF_HOUR);
  return isoDay(addDays(d, late ? 7 - day : 1));
}
// How that day reads on a button: "מחר" or "ביום ראשון".
export const retryLabel = (from = new Date()) => (daysBetween(from, retryDay(from)) === 1 ? 'מחר' : 'ביום ראשון');

// Food goes out every Sunday, and an order has to be in by the Wednesday
// 23:00 before it. So a week is named by its delivery Sunday, and whoever
// got food on the 11th is the one you are selling a subscription to for
// the 18th.
export const sundayOf = d => isoDay(addDays(dayStart(d), -dayStart(d).getDay()));

// Which Sunday's delivery a sale made at this moment lands in: the first
// one after the next deadline.
export const deliverySundayFor = from => {
  const wed = nextDeadline(from);
  return isoDay(addDays(dayStart(wed), (7 - wed.getDay()) % 7 || 7));
};

export function nextDeadline(from = new Date()) {
  const d = new Date(from);
  const wed = new Date(d);
  wed.setDate(d.getDate() + ((ORDER_DEADLINE_DAY - d.getDay() + 7) % 7));
  wed.setHours(ORDER_DEADLINE_HOUR, 0, 0, 0);
  if (wed <= d) wed.setDate(wed.getDate() + 7);
  return wed;
}

// The Sunday a lead closing now would receive food on.
export function targetSunday(from = new Date()) {
  const sun = new Date(nextDeadline(from));
  sun.setDate(sun.getDate() + 4);
  sun.setHours(8, 0, 0, 0);
  return sun;
}

export function deadlineLabel(from = new Date()) {
  const ms = nextDeadline(from) - from;
  const hours = Math.floor(ms / 3600000);
  if (hours < 1) return `נסגר בעוד ${Math.max(1, Math.round(ms / 60000))} דק׳`;
  if (hours < 24) return `נסגר בעוד ${hours} שע׳`;
  return `נסגר בעוד ${Math.floor(hours / 24)} ימים`;
}

export const debounce = (fn, ms = 150) => {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
};

export const downloadText = (filename, text, type = 'text/plain') => {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
