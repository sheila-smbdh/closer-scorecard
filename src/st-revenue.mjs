// Usage: node src/st-revenue.mjs <data.json> <YYYY-MM> <st-month.json>
// Average revenue from the Sales Tracker 2026 sheet (Sheila, Dec 14, 2026): revenue generated and closes come
// from the sheet's "Sales Person" tab, monthly block (columns R..AG: Closer, Month Key, Start, End, Sched., Live,
// Offers, Close 1, Show %, Offer %, Offer to Close %, Call to Close %, Rev. Gen., Cash Collected, Avg. Revenue,
// Cash Contribution %), the same numbers the team sees on the tracker. Call Reviewer's closed value lagged the
// sheet (for example a deposit deal logged at the cash collected), so it is no longer used for average revenue
// until Sheila says Call Reviewer is caught up.
//
// st-month.json is what the routine saved from one Composio GOOGLESHEETS_VALUES_GET read of that block
// (read only; see docs/ROUTINE.md step 3b): { pulled_at, range, values: [[R..AG], ...] }.
//
// Writes data.st_revenue = { month, pulled_at, range, closers: { key: { name, closes, rev, cash, avg } } } and
// prints each closer's numbers and anything to flag (roster closers with no row, rows matching nobody).

import fs from 'node:fs';

const [dataPath, month, stPath] = process.argv.slice(2);
if (!dataPath || !/^\d{4}-\d{2}$/.test(month ?? '') || !stPath) {
  console.error('usage: node src/st-revenue.mjs <data.json> <YYYY-MM> <st-month.json>');
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const st = JSON.parse(fs.readFileSync(stPath, 'utf8'));
if (!Array.isArray(st.values)) { console.error(`st-month.json has no values list: ${JSON.stringify(st).slice(0, 300)}`); process.exit(1); }

const money = (s) => { const v = Number(String(s ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(v) ? Math.round(v) : 0; };
const int = (s) => { const v = Number(String(s ?? '').replace(/[,\s]/g, '')); return Number.isFinite(v) ? v : 0; };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

// Sheet names are short ("Owen", "Jay Z", "Adam L"): match the key, the short name or the first name
const ALIASES = { 'jay z': 'JZ' };
const keyFor = (name) => {
  const n = norm(name);
  if (ALIASES[n]) return ALIASES[n];
  const first = n.split(' ')[0];
  return data.closers.find((c) => norm(c.key) === n || norm(c.short) === n || norm(c.name) === n)?.key
    ?? data.closers.find((c) => norm(c.name).split(' ')[0] === first || norm(c.key) === first)?.key;
};

const closers = {}, unmatched = [];
for (const r of st.values) {
  if (!r?.[0] || r[1] !== month) continue;
  const k = keyFor(r[0]);
  if (!k) { unmatched.push(r[0]); continue; }
  if (closers[k]) { console.error(`two rows for ${k} in ${month} ("${closers[k].name}" and "${r[0]}")`); process.exit(1); }
  closers[k] = { name: r[0], closes: int(r[7]), rev: money(r[12]), cash: money(r[13]), avg: money(r[14]) };
}
const missing = data.closers.map((c) => c.key).filter((k) => !closers[k]);

data.st_revenue = { month, pulled_at: st.pulled_at ?? null, range: st.range ?? null, closers, missing, unmatched };
fs.writeFileSync(dataPath, JSON.stringify(data, null, 1) + '\n');

console.log(`Sales Tracker ${month} (Sales Person tab): closes / revenue generated / average revenue`);
for (const c of data.closers) {
  const s = closers[c.key];
  console.log(s ? `  ${c.key}: ${s.closes} / $${s.rev.toLocaleString('en-US')} / ${s.closes ? '$' + Math.round(s.rev / s.closes).toLocaleString('en-US') : '-'}`
    : `  ${c.key}: no row (average revenue blank)`);
}
if (unmatched.length) console.log(`Rows matching no roster closer (left out): ${unmatched.join(', ')}`);
