// Usage: node src/st-sales.mjs <data.json> <edition> <st.json>
// Closes, revenue generated and cash per day from the Sales Tracker 2026 sheet (Sheila, Dec 14, 2026): until
// she says Call Reviewer is caught up, these come from the sheet the team sees, not from Call Reviewer's
// eod.closer_day_final (its closed value lagged the sheet, e.g. a deposit deal logged at the cash collected).
// Live calls and booked calls still come from Call Reviewer. Cash on the card still comes from the 2M tracker,
// which reads this same sheet every hour; the sheet's cash here is only the fallback for a closer the tracker
// has no row for.
//
// Run AFTER src/eod-supabase.mjs (it resets daily_closes / daily_rev). st.json is what src/st-extract.py saved.
// Overwrites, in the shapes the card already reads:
//   daily_closes[key]["MM-DD"] = Close 1   (days with closes only, month start .. through_key)
//   daily_rev[key]["MM-DD"]    = Rev. Gen. (days with revenue only)
//   activity[key].mtd|mtd2, wk|tw indexes 3, 4, 5 = closes, revenue generated, cash
// keeps Call Reviewer's numbers in sales_source.call_reviewer for the flags, and prints each closer's month to date.

import fs from 'node:fs';

const [dataPath, edition, stPath] = process.argv.slice(2);
if (!dataPath || !edition || !stPath) {
  console.error('usage: node src/st-sales.mjs <data.json> <monday|wednesday|monthly> <st.json>');
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const st = JSON.parse(fs.readFileSync(stPath, 'utf8'));
if (!Array.isArray(st.rows)) { console.error(`st.json has no rows list: ${JSON.stringify(st).slice(0, 300)}`); process.exit(1); }
const ed = data.editions?.[edition];
if (!ed) { console.error(`snapshot has no editions.${edition}`); process.exit(1); }
if (!data.eod_source) { console.error('run src/eod-supabase.mjs first (it resets daily_closes and daily_rev)'); process.exit(1); }

// Sheet names are short ("Owen", "Jay Z", "Adam L"): match the key, the short name, else the first name
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const ALIASES = { 'jay z': 'JZ' };
const keyFor = (name) => {
  const n = norm(name);
  if (ALIASES[n]) return ALIASES[n];
  return data.closers.find((c) => norm(c.key) === n || norm(c.short) === n || norm(c.name) === n)?.key
    ?? data.closers.find((c) => norm(c.name).split(' ')[0] === n.split(' ')[0])?.key;
};

const daily = {}, unmatched = new Set();
for (const [name, iso, close1, rev, cash] of st.rows) {
  const k = keyFor(name);
  if (!k) { if (close1 || rev || cash) unmatched.add(name); continue; }
  const d = iso.slice(5, 10);
  const a = ((daily[k] ??= {})[d] ??= [0, 0, 0]);
  a[0] += close1; a[1] += rev; a[2] += cash;
}

const monthStart = `${ed.through_key.slice(0, 2)}-01`;
const weekStart = ed.week_days[0];
// MM-DD compares correctly inside one month; a week that starts in the previous month (e.g. "11-30") is later
// than the month's days as text, so compare as dates in the right year order
const ord = (d) => (d.slice(0, 2) === '12' && ed.through_key.slice(0, 2) === '01' ? `0-${d}` : `1-${d}`);
const inRange = (d, from, to) => ord(d) >= ord(from) && ord(d) <= ord(to);
const sum = (k, from, to) => Object.entries(daily[k] ?? {}).filter(([d]) => inRange(d, from, to))
  .reduce((a, [, v]) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]);

const monday = edition !== 'wednesday';
const mtdKey = monday ? 'mtd' : 'mtd2', wkKey = monday ? 'wk' : 'tw';
const callReviewer = {};
data.daily_closes = {}; data.daily_rev = {};
for (const c of data.closers) {
  const k = c.key;
  const act = (data.activity[k] ??= {});
  const cr = act[mtdKey] ?? [0, 0, 0, 0, 0, 0];
  callReviewer[k] = { closes: cr[3], rev: cr[4], cash: cr[5] };
  data.daily_closes[k] = {}; data.daily_rev[k] = {};
  for (const [d, [n, rev]] of Object.entries(daily[k] ?? {}).sort()) {
    if (!inRange(d, monthStart, ed.through_key)) continue;
    if (n) data.daily_closes[k][d] = n;
    if (rev) data.daily_rev[k][d] = rev;
  }
  for (const [key, from] of [[mtdKey, monthStart], [wkKey, weekStart]]) {
    const a = [...(act[key] ?? [0, 0, 0, 0, 0, 0])];
    [a[3], a[4], a[5]] = sum(k, from, ed.through_key);
    act[key] = a;
  }
}
const missing = data.closers.map((c) => c.key).filter((k) => !daily[k]);
data.sales_source = {
  from: st.source ?? 'Sales Tracker 2026, tab Inputs', exported_at: st.exported_at ?? null,
  edition, rows: st.rows.length, through_key: ed.through_key,
  no_rows: missing, unmatched: [...unmatched], bad_dates: st.bad_dates ?? [], call_reviewer: callReviewer,
};
fs.writeFileSync(dataPath, JSON.stringify(data, null, 1) + '\n');

console.log(`${st.rows.length} Sales Tracker rows -> ${edition}, month to date through ${ed.through_key} (closes / revenue / cash; Call Reviewer in brackets):`);
for (const c of data.closers) {
  const a = data.activity[c.key][mtdKey], cr = callReviewer[c.key];
  console.log(`  ${c.key}: ${a[3]} / $${a[4].toLocaleString('en-US')} / $${a[5].toLocaleString('en-US')}  [${cr.closes} / $${cr.rev.toLocaleString('en-US')} / $${cr.cash.toLocaleString('en-US')}]`);
}
if (unmatched.size) console.log(`Sheet names matching no roster closer (left out): ${[...unmatched].join(', ')}`);
