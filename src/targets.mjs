// Closer-facing targets in data/targets/<YYYY-MM>.json: the card's month goal, closes target, goal-to-date,
// pace badge and weekly targets all come from this file. From Dec 4, 2026 (Sheila) src/sync-targets.mjs
// fills it from the 2M pace tracker every run: each closer's cash goal is the tracker's `month_target`,
// and the curve is the tracker's Closer pace (the stretch line Sheila sets with the "Closer pace" slider,
// `closer_cum_share` in the tracker's closer_goal_curve_daily view), not its realistic pace.
//
// File shape:
//   { "month": "2026-12",
//     "daily": [0.0177, 0.0387, ..., 1],              // optional: cumulative share of the month by the end
//                                                     // of each day (the tracker's Closer pace), ends at 1
//     "weeks": [0.12, 0.18, 0.2, 0.25, 0.25],        // share of the month per week (Mon-Sun weeks from
//                                                     // Dec 2026, see monthWeeks below), must add up to 1;
//                                                     // with `daily`, read off it at each week's last day
//     "closers": { "Owen": { "cash": 450000, "closes": 26 }, ... } }   // closes: the tracker's closes_goal
//                                                     // (from Dec 4, 2026); without it cash ÷ $17,500

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Weeks of the month for the Weekly Scorecard and the targets file's weekly shares.
// From December 2026 (Sheila, Nov 9): every week ends on a Sunday, the day the Monday card's window
// ends, so a Monday card always closes out a week and its goal to date equals that week's row.
// Week 1 runs from the 1st through the first Sunday (Dec 2026: Tue Dec 1 to Sun Dec 6); when the 1st is
// itself a Sunday, that day joins the next week. The last week ends on the month's last day.
// November 2026 and earlier keep the tracker's Sun-Sat weeks (monthWeeksSunSat): closers had already seen
// November's weekly targets. In those months the Monday card's goal to date stops at the last finished
// week instead (src/metrics.mjs), so it still equals a week row.
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function monthWeeks(year, monthIdx, dim) {
  if (year * 12 + monthIdx < 2026 * 12 + 11) return monthWeeksSunSat(year, monthIdx, dim);
  const dow = (d) => new Date(Date.UTC(year, monthIdx, d)).getUTCDay();
  const mon = MONTH_ABBR[monthIdx];
  let firstSunday = 1;
  while (dow(firstSunday) !== 0) firstSunday++;
  if (firstSunday === 1) firstSunday = 8; // a Sunday 1st joins the first Mon-Sun week
  const segs = [{ start: 1, end: Math.min(firstSunday, dim) }];
  for (let s = segs[0].end + 1; s <= dim; s = segs.at(-1).end + 1) segs.push({ start: s, end: Math.min(s + 6, dim) });
  return segs.map((seg, i) => {
    const days = seg.end - seg.start + 1;
    const final = i === segs.length - 1 && segs.length > 1 && dow(seg.end) !== 0;
    const range = `${DAY[dow(seg.start)]}-${DAY[dow(seg.end)]}`;
    return {
      ...seg,
      label: final ? 'Final stretch' : `Week ${i + 1}`,
      dates: seg.start === seg.end ? `${mon} ${seg.start}` : `${mon} ${seg.start} → ${seg.end}`,
      span: final ? `${days}-day finale` : days === 7 ? 'Mon-Sun' : `${range}, ${days} days`,
    };
  });
}

// Port of the tracker's computeMonthWeeks (src/lib/compute/projections.ts in smbdh-2m-tracker)
function monthWeeksSunSat(year, monthIdx, dim) {
  const dow = (d) => new Date(Date.UTC(year, monthIdx, d)).getUTCDay();
  const mon = MONTH_ABBR[monthIdx];
  let firstSunday = 1;
  while (firstSunday <= 7 && dow(firstSunday) !== 0) firstSunday++;
  const segs = [{ start: 1, end: Math.min(firstSunday + 6, dim) }];
  for (let s = segs[0].end + 1; s <= dim; s = segs.at(-1).end + 1) segs.push({ start: s, end: Math.min(s + 6, dim) });
  return segs.map((seg, i) => {
    const days = seg.end - seg.start + 1;
    const final = i === segs.length - 1 && segs.length > 1 && days < 7;
    return {
      ...seg,
      label: final ? 'Final stretch' : `Week ${i + 1}`,
      dates: seg.start === seg.end ? `${mon} ${seg.start}` : `${mon} ${seg.start} → ${seg.end}`,
      span: final ? `${days}-day finale` : i === 0 && firstSunday > 1 ? `Sun-Sat + ${firstSunday - 1}-day lead-in` : 'Sun-Sat',
    };
  });
}

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'targets');
export const AVG_DEAL = 17500;

export function readTargets(month) {
  const file = path.join(DIR, `${month}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

// A snapshot carries the targets it was built with (`closer_targets[month]`); otherwise read the file
export const targetsFor = (data, month) => data.closer_targets?.[month] ?? readTargets(month);

export const nextMonthKey = (month) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
export const daysIn = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

// Problems with a month's file, for the run flags (an empty list means it is usable)
export function checkTargets(t, month) {
  if (!t) return [`no targets file for ${month} (data/targets/${month}.json)`];
  const [y, m] = month.split('-').map(Number);
  const weeks = monthWeeks(y, m - 1, daysIn(month));
  const out = [];
  if (t.weeks?.length !== weeks.length) out.push(`${month}: ${t.weeks?.length ?? 0} weekly shares for ${weeks.length} weeks`);
  const sum = (t.weeks ?? []).reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 0.005) out.push(`${month}: weekly shares add up to ${Math.round(sum * 1000) / 10}%, not 100%`);
  if (t.daily && t.daily.length !== daysIn(month)) out.push(`${month}: daily curve has ${t.daily.length} days, the month has ${daysIn(month)}`);
  return out;
}

// Cumulative share of the month by the end of each day: the tracker's Closer pace day by day when the file
// has it (`daily`), otherwise each week's share spread evenly over its days
export function dailyCurve(t, month) {
  if (t.daily?.length === daysIn(month)) return [...t.daily];
  const [y, m] = month.split('-').map(Number);
  const curve = [];
  let acc = 0;
  monthWeeks(y, m - 1, daysIn(month)).forEach((w, i) => {
    const days = w.end - w.start + 1, share = t.weeks[i] ?? 0;
    for (let d = 1; d <= days; d++) curve.push(acc + (share * d) / days);
    acc += share;
  });
  return curve;
}

// The 2M tracker's split of whole closes over weeks (largestRemainder in its src/lib/scorecard/closerCurve.ts):
// floor each week's share of the total, then hand the leftover closes to the largest remainders (earlier
// week on a tie), so the weeks add up exactly to the month's closes target
export function largestRemainder(total, shares) {
  const t = Math.max(0, Math.round(total));
  const sum = shares.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0 || !shares.length) return shares.map(() => 0);
  const raw = shares.map((s) => (Math.max(0, s) / sum) * t);
  const base = raw.map(Math.floor);
  let left = t - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) { if (left <= 0) break; base[i] += 1; left -= 1; }
  return base;
}

// Closes target per card week (the tracker's method on the card's weeks), and the running total at each
// week's end: closesByWeekEnd(t, closes)(day) for a day that ends a week (0 before the month)
export function closesByWeekEnd(t, month, closes) {
  const [y, m] = month.split('-').map(Number);
  const weeks = monthWeeks(y, m - 1, daysIn(month));
  const per = largestRemainder(closes, t.weeks ?? []);
  const cum = new Map([[0, 0]]);
  weeks.reduce((acc, w, i) => { cum.set(w.end, acc + (per[i] ?? 0)); return acc + (per[i] ?? 0); }, 0);
  return { per, at: (d) => cum.get(d) ?? null };
}

// One closer's month targets, or null when the file has none for them
export function closerTargets(t, key) {
  const c = t?.closers?.[key];
  if (!c?.cash) return null;
  return { cash: c.cash, closes: c.closes ?? Math.ceil(c.cash / AVG_DEAL) };
}

// The tracker's pace bands, applied to the card's own goal to date
export function paceStatus(cash, expected) {
  if (!expected) return null;
  const r = cash / expected;
  return r >= 1.05 ? 'ahead' : r >= 0.97 ? 'on_pace' : r >= 0.9 ? 'slightly_behind' : 'behind';
}
