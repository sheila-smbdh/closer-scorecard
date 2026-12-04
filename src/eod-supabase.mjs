// Usage: node src/eod-supabase.mjs <data.json> <edition> <rows.json>
// From Dec 4, 2026 (Sheila) the Call Reviewer Supabase project's EOD view, eod.closer_day_final, is the
// single source for live calls, booked calls, closes, revenue generated and offers on the cards. The EOD
// Tracker and Sales Tracker sheets are stale and no longer read. Cash still comes from the 2M tracker.
//
// rows.json is what the routine saved with one inline curl to the Supabase Management API's read-only
// query endpoint (this script never calls Supabase itself; see docs/ROUTINE.md step 3):
//   select day, closer, slack_id, scheduled, showed, no_show, canceled, rescheduled, offers, closes,
//          closed_value_cents, cash_cents, recount_pending
//   from eod.closer_day_final where day between '<first day of the week or month>' and '<through>'
//
// Writes into the snapshot, in the shapes the card already reads:
//   daily_eod[key]["MM-DD"]    = [scheduled, showed, no_show, canceled, rescheduled]
//   daily_closes[key]["MM-DD"] = closes        (days with closes only)
//   daily_rev[key]["MM-DD"]    = revenue $     (closed value, days with revenue only)
//   activity[key].mtd|mtd2, wk|tw = [scheduled, showed, offers, closes, revenue $, cash $]
// and clears the sheet-only blocks (daily_st, eod_inferred). Prints the totals and anything to flag.

import fs from 'node:fs';

const [dataPath, edition, rowsPath] = process.argv.slice(2);
if (!dataPath || !edition || !rowsPath) {
  console.error('usage: node src/eod-supabase.mjs <data.json> <monday|wednesday|monthly> <rows.json>');
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const rows = JSON.parse(fs.readFileSync(rowsPath, 'utf8'));
if (!Array.isArray(rows)) { console.error(`rows.json is not a list of rows: ${JSON.stringify(rows).slice(0, 300)}`); process.exit(1); }
const ed = data.editions?.[edition];
if (!ed) { console.error(`snapshot has no editions.${edition}`); process.exit(1); }

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const keyFor = (r) => (data.closers.find((c) => c.slack && c.slack === r.slack_id)
  ?? data.closers.find((c) => norm(c.name) === norm(r.closer)))?.key;

const daily = {}, pending = new Set(), unknown = new Set();
for (const r of rows) {
  const k = keyFor(r);
  if (!k) { unknown.add(r.closer); continue; }
  const d = r.day.slice(5, 10);
  (daily[k] ??= {})[d] = r;
  if (r.recount_pending) pending.add(`${k} ${d}`);
}

const n = (v) => Number(v ?? 0);
const dollars = (c) => Math.round(n(c) / 100);
const monthStart = `${ed.through_key.slice(0, 2)}-01`;
const weekStart = ed.week_days[0];
const sum = (k, from, to) => {
  const a = [0, 0, 0, 0, 0, 0];
  for (const [d, r] of Object.entries(daily[k] ?? {})) {
    if (d < from || d > to) continue;
    a[0] += n(r.scheduled); a[1] += n(r.showed); a[2] += n(r.offers); a[3] += n(r.closes);
    a[4] += dollars(r.closed_value_cents); a[5] += dollars(r.cash_cents);
  }
  return a;
};

const monday = edition !== 'wednesday';
data.daily_eod = {}; data.daily_closes = {}; data.daily_rev = {};
for (const c of data.closers) {
  const k = c.key;
  data.daily_eod[k] = {}; data.daily_closes[k] = {}; data.daily_rev[k] = {};
  for (const [d, r] of Object.entries(daily[k] ?? {}).sort()) {
    data.daily_eod[k][d] = [n(r.scheduled), n(r.showed), n(r.no_show), n(r.canceled), n(r.rescheduled)];
    if (d >= monthStart && d <= ed.through_key) {
      if (n(r.closes)) data.daily_closes[k][d] = n(r.closes);
      if (n(r.closed_value_cents)) data.daily_rev[k][d] = dollars(r.closed_value_cents);
    }
  }
  data.activity[k] = { ...(data.activity[k] ?? {}),
    [monday ? 'mtd' : 'mtd2']: sum(k, monthStart, ed.through_key),
    [monday ? 'wk' : 'tw']: sum(k, weekStart, ed.through_key) };
}
data.daily_st = {};
data.eod_inferred = {};
data.eod_source = {
  from: 'Call Reviewer Supabase (rcpzrxuhzacakrlglxuv), eod.closer_day_final',
  edition, rows: rows.length, through_key: ed.through_key,
  recount_pending: [...pending], unmatched_closers: [...unknown],
};
for (const key of ['_daily_note', '_daily_closes_note', '_daily_rev_note']) delete data[key];
fs.writeFileSync(dataPath, JSON.stringify(data, null, 1) + '\n');

const mtdKey = monday ? 'mtd' : 'mtd2';
console.log(`${rows.length} Call Reviewer rows -> ${edition}, month to date through ${ed.through_key} (live calls / closes / revenue):`);
for (const c of data.closers) {
  const a = data.activity[c.key][mtdKey];
  console.log(`  ${c.key}: ${a[1]} live / ${a[3]} closes / $${a[4].toLocaleString('en-US')}${daily[c.key] ? '' : '  (no rows: reads as zeros)'}`);
}
if (pending.size) console.log(`  FLAG recount pending (counts may still change): ${[...pending].join(', ')}`);
if (unknown.size) console.log(`  not on the roster (no card): ${[...unknown].join(', ')}`);
