// Usage: node src/sync-targets.mjs <data.json> <YYYY-MM> <curve.json> <plan.json>
// From December 2026 (Sheila, Dec 4, 2026; approved by Jay) each closer's month cash goal is the one
// published in the 2M pace tracker (`month_target` from /api/read/closers?month=<YYYY-MM>), not a number
// Sheila hands over. This writes those goals into data/targets/<YYYY-MM>.json (`closers[key].cash`) for
// every closer on the snapshot's roster (`closers`).
//
// The weekly split comes from the tracker too (Sheila, Dec 4, 2026): the Closer pace she sets with the
// tracker's "Closer pace" slider (points of the month moved into Weeks 1 and 2). The tracker writes it to
// the Call Reviewer Supabase project's view closer_goal_curve_daily (`closer_cum_share`, one row per day).
// curve.json is what the routine saved with one inline curl to the Management API's read-only query
// endpoint (this script never calls Supabase itself; see docs/ROUTINE.md step 5a). The file gets the
// curve day by day (`daily`) and each card week's share read off it (`weeks`, Sunday-ending weeks, which
// differ from the tracker's Sun-Sat weeks). Without curve.json the file keeps its existing split and the
// run prints a warning.
//
// Closes targets follow the tracker's method too (Sheila, Dec 4, 2026): plan.json is the tracker's
// closer_plan rows for the month (same project, one more read-only curl), and each closer's `closes` is its
// `closes_goal` (month goal ÷ the tracker's average cash per close, rounded up). The card splits it over
// its weeks by largest remainder on the weekly shares, as the tracker does (src/targets.mjs).
// Live calls targets do NOT come from the tracker (Sheila: 15 a week, 12 in the last week; src/metrics.mjs).
// Closers the tracker tracks but the roster leaves out (Justin Wood in December 2026) are not written,
// so they get no card. A roster closer with no tracker target is removed from the file (no card that
// month) and listed. Prints one line per change so the run can flag it.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { monthWeeks, daysIn } from './targets.mjs';

const [dataPath, month, curvePath, planPath] = process.argv.slice(2);
if (!dataPath || !/^\d{4}-\d{2}$/.test(month ?? '')) {
  console.error('usage: node src/sync-targets.mjs <data.json> <YYYY-MM> <curve.json> <plan.json>');
  process.exit(1);
}
const token = process.env.TRACKER_READ_TOKEN;
if (!token) { console.error('TRACKER_READ_TOKEN is not set'); process.exit(1); }

const res = await fetch(`https://smbdh-2m-tracker.vercel.app/api/read/closers?month=${month}`, { headers: { Authorization: `Bearer ${token}` } });
const body = await res.json().catch(() => null);
if (!res.ok || !body?.ok) {
  console.error(`tracker read failed (closers ${month}): HTTP ${res.status} ${body?.error ?? ''}`);
  process.exit(1);
}

// Same name matching as src/fetch-tracker.mjs: tracker names follow the Sales Tracker ("Jay Z", "Adam L")
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z ]/g, '').trim();
const ALIASES = { JZ: ['jay z', 'jordan zadrozny', 'jordan'] };
function findRow(list, c) {
  const names = [c.name, c.short, c.name.split(' ')[0], ...(ALIASES[c.key] ?? [])].map(norm);
  return list.find((r) => names.includes(norm(r.name)))
    ?? list.find((r) => names.includes(norm(r.name).split(' ')[0]));
}

const roster = JSON.parse(fs.readFileSync(dataPath, 'utf8')).closers;
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'targets', `${month}.json`);
const t = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { month, weeks: [], closers: {} };
const rows = body.data.closers;

// The tracker's closes targets, by rep_id
let planRows = null;
if (planPath) {
  planRows = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  if (!Array.isArray(planRows)) { console.error(`plan file is not a list of rows: ${JSON.stringify(planRows).slice(0, 300)}`); process.exit(1); }
}
const closesByRep = new Map((planRows ?? []).map((p) => [p.rep_id, p]));

const changes = [], missing = [], notHandSet = [], noCloses = [];
const used = new Set();
const closers = {};
for (const c of roster) {
  const r = findRow(rows, c);
  if (r) used.add(r.rep_id);
  const cash = r?.month_target ?? null;
  const old = t.closers?.[c.key]?.cash ?? null;
  if (!cash) { if (old) changes.push(`${c.key}: $${old.toLocaleString()} -> no tracker target (no card)`); missing.push(c.key); continue; }
  if (r.target_source !== 'hand_set') notHandSet.push(`${c.key} (${r.target_source})`);
  const p = closesByRep.get(r.rep_id);
  // The plan rows can trail the read API by an hour; if the goals differ, apply the tracker's formula to the
  // card's goal instead of taking a closes target made for another goal
  const avg = Number(p?.avg_cash_per_close);
  let closes = p?.closes_goal != null ? Number(p.closes_goal) : null;
  if (closes == null) noCloses.push(c.key);
  else if (Number(p.month_goal) !== cash && avg > 0) {
    closes = Math.ceil(cash / avg);
    changes.push(`${c.key}: tracker plan goal $${Number(p.month_goal).toLocaleString()} differs from month_target $${cash.toLocaleString()}; closes = ceil(goal / $${avg.toLocaleString()})`);
  }
  const oldCloses = t.closers?.[c.key]?.closes ?? null;
  closers[c.key] = { cash, ...(closes != null ? { closes } : {}) };
  if (old !== cash) changes.push(`${c.key}: ${old ? `$${old.toLocaleString()}` : 'none'} -> $${cash.toLocaleString()}`);
  if (closes != null && oldCloses !== closes) changes.push(`${c.key} closes target: ${oldCloses ?? 'cash ÷ $17,500'} -> ${closes}`);
}
const offRoster = rows.filter((r) => !used.has(r.rep_id) && r.month_target).map((r) => `${r.name} $${r.month_target.toLocaleString()}`);

t.closers = closers;

// Weekly split: the tracker's Closer pace, day by day, read off at each card week's last day
const curveNotes = [];
if (curvePath) {
  const rows = JSON.parse(fs.readFileSync(curvePath, 'utf8'));
  if (!Array.isArray(rows)) { console.error(`curve file is not a list of rows: ${JSON.stringify(rows).slice(0, 300)}`); process.exit(1); }
  const dim = daysIn(month);
  const byDay = new Map(rows.filter((r) => String(r.day).startsWith(month)).map((r) => [Number(String(r.day).slice(8, 10)), Number(r.closer_cum_share)]));
  const lost = Array.from({ length: dim }, (_, i) => i + 1).filter((d) => !Number.isFinite(byDay.get(d)));
  if (lost.length) curveNotes.push(`no Closer pace in the tracker for ${month} day(s) ${lost.join(', ')}: weekly split NOT updated, kept the file's`);
  else {
    // A goal raised after a week started can leave the tracker's curve ending a little off 1 (frozen weeks);
    // the card spreads one month goal, so scale it to end at exactly 1
    const end = byDay.get(dim);
    if (Math.abs(end - 1) > 0.0005) curveNotes.push(`tracker's Closer pace ends at ${(end * 100).toFixed(2)}%, scaled to 100%`);
    const daily = Array.from({ length: dim }, (_, i) => Math.round((byDay.get(i + 1) / end) * 1e6) / 1e6);
    const [y, m] = month.split('-').map(Number);
    const ends = monthWeeks(y, m - 1, dim).map((w) => w.end);
    const weeks = ends.map((e, i) => Math.round((daily[e - 1] - (i ? daily[ends[i - 1] - 1] : 0)) * 1e4) / 1e4);
    weeks[weeks.length - 1] = Math.round((1 - weeks.slice(0, -1).reduce((a, b) => a + b, 0)) * 1e4) / 1e4; // exact 100%
    const pts = rows.find((r) => r.closer_shift_pts != null)?.closer_shift_pts;
    const old = (t.weeks ?? []).map((w) => `${(w * 100).toFixed(1)}%`).join(' / ');
    const now = weeks.map((w) => `${(w * 100).toFixed(1)}%`).join(' / ');
    if (old !== now) curveNotes.push(`weekly split ${old || 'none'} -> ${now}`);
    t.daily = daily;
    t.weeks = weeks;
    t.weeks_source = { from: "2M pace tracker Closer pace (Call Reviewer Supabase closer_goal_curve_daily.closer_cum_share)", month, ...(pts != null ? { closer_shift_pts: pts } : {}), latest_row_update: rows.map((r) => r.updated_at).filter(Boolean).sort().at(-1) ?? null, synced_at: new Date().toISOString() };
  }
} else curveNotes.push('no curve file given: weekly split NOT synced from the tracker, kept the file\'s');

if (planRows) {
  const avg = planRows.find((p) => p.avg_cash_per_close != null)?.avg_cash_per_close;
  t.closes_source = { from: "2M pace tracker closes_goal (Call Reviewer Supabase closer_plan): month goal ÷ avg cash per close, rounded up", month, ...(avg != null ? { avg_cash_per_close: Number(avg) } : {}), synced_at: new Date().toISOString() };
}
t.cash_source = { from: '2M pace tracker /api/read/closers month_target', month, data_pulled_at: body.data_pulled_at, synced_at: new Date().toISOString() };
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(t, null, 1) + '\n');

const total = Object.values(closers).reduce((a, c) => a + c.cash, 0);
console.log(`${month}: ${Object.keys(closers).length} closer goals from the tracker, $${total.toLocaleString()} on cards`);
for (const line of changes) console.log(`  changed ${line}`);
if (missing.length) console.log(`  no tracker target, no card: ${missing.join(', ')}`);
if (notHandSet.length) console.log(`  not hand-set in the tracker: ${notHandSet.join(', ')}`);
if (offRoster.length) console.log(`  in the tracker but not carded: ${offRoster.join(', ')}`);
for (const line of curveNotes) console.log(`  ${line}`);
if (!planPath) console.log('  no plan file given: closes targets NOT synced from the tracker (cash ÷ $17,500)');
else if (noCloses.length) console.log(`  no tracker closes target, using cash ÷ $17,500: ${noCloses.join(', ')}`);
if (!t.weeks?.length) console.log(`  no weekly split in data/targets/${month}.json: cards cannot go out until the tracker has a Closer pace for ${month}`);
