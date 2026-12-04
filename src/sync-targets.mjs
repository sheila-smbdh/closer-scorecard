// Usage: node src/sync-targets.mjs <data.json> <YYYY-MM>
// From December 2026 (Sheila, Dec 4, 2026; approved by Jay) each closer's month cash goal is the one
// published in the 2M pace tracker (`month_target` from /api/read/closers?month=<YYYY-MM>), not a number
// Sheila hands over. This writes those goals into data/targets/<YYYY-MM>.json (`closers[key].cash`) for
// every closer on the snapshot's roster (`closers`), keeping the file's weekly split (`weeks`) and note.
// Closers the tracker tracks but the roster leaves out (Justin Wood in December 2026) are not written,
// so they get no card. A roster closer with no tracker target is removed from the file (no card that
// month) and listed. Prints one line per change so the run can flag it.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [dataPath, month] = process.argv.slice(2);
if (!dataPath || !/^\d{4}-\d{2}$/.test(month ?? '')) {
  console.error('usage: node src/sync-targets.mjs <data.json> <YYYY-MM>');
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

const changes = [], missing = [], notHandSet = [];
const used = new Set();
const closers = {};
for (const c of roster) {
  const r = findRow(rows, c);
  if (r) used.add(r.rep_id);
  const cash = r?.month_target ?? null;
  const old = t.closers?.[c.key]?.cash ?? null;
  if (!cash) { if (old) changes.push(`${c.key}: $${old.toLocaleString()} -> no tracker target (no card)`); missing.push(c.key); continue; }
  if (r.target_source !== 'hand_set') notHandSet.push(`${c.key} (${r.target_source})`);
  closers[c.key] = { ...(t.closers?.[c.key] ?? {}), cash };
  if (old !== cash) changes.push(`${c.key}: ${old ? `$${old.toLocaleString()}` : 'none'} -> $${cash.toLocaleString()}`);
}
const offRoster = rows.filter((r) => !used.has(r.rep_id) && r.month_target).map((r) => `${r.name} $${r.month_target.toLocaleString()}`);

t.closers = closers;
t.cash_source = { from: '2M pace tracker /api/read/closers month_target', month, data_pulled_at: body.data_pulled_at, synced_at: new Date().toISOString() };
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(t, null, 1) + '\n');

const total = Object.values(closers).reduce((a, c) => a + c.cash, 0);
console.log(`${month}: ${Object.keys(closers).length} closer goals from the tracker, $${total.toLocaleString()} on cards`);
for (const line of changes) console.log(`  changed ${line}`);
if (missing.length) console.log(`  no tracker target, no card: ${missing.join(', ')}`);
if (notHandSet.length) console.log(`  not hand-set in the tracker: ${notHandSet.join(', ')}`);
if (offRoster.length) console.log(`  in the tracker but not carded: ${offRoster.join(', ')}`);
if (!t.weeks?.length) console.log(`  no weekly split in data/targets/${month}.json yet: cards cannot go out until Sheila gives one`);
