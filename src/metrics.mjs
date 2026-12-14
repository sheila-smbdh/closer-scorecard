// Turns the raw pulls (tracker pace, activity windows, slots) into scorecard metrics with a
// status per tile. Every definition here is mirrored in the README metric table; change both together.

export const TARGETS = {
  slotsPerWeek: 35,        // capacity over the next 7 days: open discovery start times + booked client calls
  avgRevenueFloor: 17500,  // MTD revenue generated / closes
  livePerWeek: 15,         // live calls per week (Sheila, Dec 4, 2026)
  livePerWeekLast: 12,     // the month's last Weekly Scorecard week: 80% of 15, closers focus on closing
};

// Live calls target month to date through `day` (Sheila, Dec 4, 2026): 15 a week, 12 in the month's last
// week (the Weekly Scorecard's last row), each spread evenly over its days (15/7 a day, 12/7 in the last
// week), so a short first week or final stretch gets its share. Rounded to a whole call.
export function liveTarget(monthKey, day) {
  const [y, mo] = monthKey.split('-').map(Number);
  const weeks = monthWeeks(y, mo - 1, daysIn(monthKey));
  const lastStart = weeks.at(-1).start;
  let t = 0;
  for (let d = 1; d <= day; d++) t += (d >= lastStart ? TARGETS.livePerWeekLast : TARGETS.livePerWeek) / 7;
  return Math.round(t);
}

import { targetsFor, closerTargets, checkTargets, dailyCurve, paceStatus, nextMonthKey, monthWeeks, daysIn } from './targets.mjs';

// Activity arrays: [booked calls, live calls, offers, closes, revenue generated, cash collected]
const CALLS = 0, LIVE = 1, CLOSES = 3, REV = 4, CASH = 5;

// green: hit, red: below target, blue: tracked with no target. No yellow band on the tiles.
export function status(value, target) {
  if (target == null || value == null) return 'track';
  if (value >= target) return 'hit';
  return 'missed';
}

// Tracker pace.status -> tile color
const TRACKER_STATUS = { ahead: 'hit', on_pace: 'hit', slightly_behind: 'missed', behind: 'missed' };
// The 2M tracker's pace words (pace_label / week pills), used for the badge and the Pacing tile
export const PACE_LABEL = { ahead: 'Ahead of pace', on_pace: 'On pace', slightly_behind: 'Slightly behind', behind: 'Behind pace' };

// Booked/showed for one closer over [from, to] ("MM-DD"). From Dec 4, 2026 `daily_eod` is the Call Reviewer
// Supabase view eod.closer_day_final (src/eod-supabase.mjs), the single source (Sheila): the EOD Tracker
// and Sales Tracker sheets are stale. `daily_st` fills only exist in older snapshots (empty from Dec 4).
export function bookedShowed(data, key, from, to) {
  const eod = data.daily_eod?.[key] ?? {};
  const st = data.daily_st?.[key] ?? {};
  const t = { booked: 0, showed: 0, noShow: 0, cancel: 0, resched: 0, filled: [], hasEod: Object.keys(eod).length > 0 };
  const days = new Set([...Object.keys(eod), ...Object.keys(st)].filter((d) => d >= from && d <= to));
  for (const d of [...days].sort()) {
    if (eod[d]) {
      const [b, s, ns, cx, rs] = eod[d];
      t.booked += b; t.showed += s; t.noShow += ns; t.cancel += cx; t.resched += rs;
    } else if (st[d] && (st[d][0] || st[d][1])) {
      t.booked += st[d][0]; t.showed += st[d][1];
      t.filled.push(d);
    }
  }
  return t;
}

export function closerMetrics(data, closer, edition) {
  const ed = cardEdition(data, edition);
  // A closer with no Call Reviewer rows yet reads as all zeros
  const zero = [0, 0, 0, 0, 0, 0];
  const act = data.activity[closer.key] ?? { mtd: zero, mtd2: zero, wk: zero, tw: zero };
  // Monday and the 1st-of-month edition both cover full weeks: they read the Monday-style windows
  // (mtd, wk, business_days_elapsed_mon). Wednesday reads mtd2 / tw.
  const monday = edition !== 'wednesday';
  const mtd = monday ? act.mtd : act.mtd2;
  const newHire = closer.new_hire;

  const k = closer.key;
  const wk = bookedShowed(data, k, ed.week_days[0], ed.through_key);
  const monthStart = `${ed.through_key.slice(0, 2)}-01`;
  const mtdBS = bookedShowed(data, k, monthStart, ed.through_key);
  const source = data.eod_source ? (mtdBS.hasEod ? 'supabase' : 'none') : wk.hasEod ? 'eod' : 'sales_tracker';

  // Live calls: showed, month to date (Call Reviewer eod.closer_day_final), against liveTarget (set below, once the
  // window's month is known)
  const live = { value: mtdBS.showed, mtdBooked: mtdBS.booked, week: wk.showed, booked: wk.booked, source, status: 'track' };

  // Slots = discovery capacity: open start times (Messi's next-7-days count) + discovery calls already
  // booked in those 7 days (Calendly, as of the post). The 25 target is on the sum.
  const capacity = (day) => {
    const open = data.messi_slots?.[day]?.[k];
    if (open == null) return null;
    const booked = data.slots_booked?.[day]?.[k] ?? null;
    return { open, booked, value: open + (booked ?? 0) };
  };
  // Average over Messi's daily posts in a window (his count starts Oct 9, so month to date = since then)
  // `messi_slots_from` ("MM-DD"): posts before it used an older, less accurate count and are left out
  // (October 2026: Messi switched to the team discovery links on the Oct 21 post)
  const validFrom = data.messi_slots_from ?? '00-00';
  const slotAvg = (from, to) => {
    const posts = Object.keys(data.messi_slots ?? {}).filter((d) => d >= from && d <= to && d >= validFrom).sort().map(capacity).filter(Boolean);
    if (!posts.length) return { value: null, target: TARGETS.slotsPerWeek, status: 'track' };
    const avg = (f) => Math.round(posts.reduce((a, p) => a + f(p), 0) / posts.length);
    const hasBooked = posts.every((p) => p.booked != null);
    const value = avg((p) => p.value);
    // Round the total and booked; open is the remainder, so booked + open always equals the total shown
    const booked = hasBooked ? Math.min(value, avg((p) => p.booked)) : null;
    return { value, open: booked == null ? avg((p) => p.open) : value - booked, booked,
      low: Math.min(...posts.map((p) => p.value)), posts: posts.length, target: TARGETS.slotsPerWeek,
      status: status(value, TARGETS.slotsPerWeek) };
  };
  const slotsMtd = slotAvg(monthStart, ed.through_key);
  slotsMtd.since = Object.keys(data.messi_slots ?? {}).filter((d) => d >= monthStart && d >= validFrom).sort()[0] ?? null;
  // Upcoming: the edition-day post, next 7 days
  const up = capacity(ed.slots_post_day) ?? (data.slots?.[edition]?.[k] == null ? null : { open: data.slots[edition][k], booked: null, value: data.slots[edition][k] });
  const slots = up ? { ...up, target: TARGETS.slotsPerWeek, status: status(up.value, TARGETS.slotsPerWeek) }
    : { value: null, target: TARGETS.slotsPerWeek, status: 'track' };

  // Revenue generated is only pulled month to date. A trimmed window uses `daily_rev` (per day, from the same
  // Sales Tracker rows as daily_closes) when the snapshot has it; without it the month-to-date revenue still
  // holds when nobody closed after the window's last day, and otherwise there is no number (flagged)
  let revCloses = mtd[CLOSES], rev = mtd[REV], revUncut = false;
  if (ed.tracker_key) {
    revCloses = closesTo(data, k, monthStart, ed.through_key);
    if (data.daily_rev?.[k]) rev = Object.entries(data.daily_rev[k]).filter(([d]) => d >= monthStart && d <= ed.through_key).reduce((a, [, v]) => a + v, 0);
    else if (closesTo(data, k, nextDay(ed.through_key), ed.data_through_key) > 0) { rev = null; revUncut = true; }
  }
  const avgRevenue = {
    value: revCloses && rev != null ? rev / revCloses : null, rev, closes: revCloses, uncut: revUncut,
    target: TARGETS.avgRevenueFloor,
  };
  // A floor is pass/fail: no yellow band
  avgRevenue.status = avgRevenue.value == null ? 'track'
    : avgRevenue.value >= TARGETS.avgRevenueFloor ? 'hit' : 'missed';

  // Cash pace: actual cash from the tracker read API; the goal (month target, curve, goal to date, pace
  // badge) from Sheila's closer-facing targets file for the month (src/targets.mjs), never the tracker's
  const tr = trackerFor(data, ed);
  const tp = tr?.closers?.[k] ?? null;
  const monthKey = tr?.through?.slice(0, 7);
  const tf = monthKey ? targetsFor(data, monthKey) : null;

  // From Dec 14, 2026 (Sheila) average revenue is the Sales Tracker's: revenue generated / Close 1 for the
  // month, from the sheet's Sales Person tab (src/st-revenue.mjs), the number the team sees. Call Reviewer's
  // closed value lagged the sheet. A snapshot without st_revenue for the card's month keeps the Call Reviewer
  // number above (flagged).
  const stRev = data.st_revenue;
  if (stRev && (!monthKey || stRev.month === monthKey)) {
    const s = stRev.closers?.[k];
    Object.assign(avgRevenue, { value: s?.closes ? s.rev / s.closes : null, rev: s?.rev ?? 0, closes: s?.closes ?? 0,
      uncut: false, source: 'sales_tracker', crRev: rev, crCloses: revCloses });
    avgRevenue.status = avgRevenue.value == null ? 'track' : avgRevenue.value >= TARGETS.avgRevenueFloor ? 'hit' : 'missed';
  } else avgRevenue.source = 'call_reviewer';
  const ct = closerTargets(tf, k);
  const usable = ct && !checkTargets(tf, monthKey).length;
  const curve = usable ? dailyCurve(tf, monthKey) : null;
  // No tracker row (a setter not yet in the 2M tracker): Sales Tracker month to date, which a trimmed
  // window cannot cut at its last day (flagged in runFlags)
  const cashValue = tp ? tp.cash : mtd[CASH];
  const dayNow = tp?.daily_cash?.length || (tr?.through ? Number(tr.through.slice(8, 10)) : null);
  // Goal to date at the window's last day (cardEdition: on Monday cards, the end of the last finished week)
  const expected = usable && dayNow ? ct.cash * curve[dayNow - 1] : null;
  const pace = expected ? paceStatus(cashValue ?? 0, expected) : null;
  const cash = {
    value: cashValue, expected, monthTarget: usable ? ct.cash : null, closesTarget: usable ? ct.closes : null,
    source: tp ? 'tracker' : 'sales_tracker', salesTrackerCash: mtd[CASH], targetsMonth: monthKey,
    status: pace ? TRACKER_STATUS[pace] : 'track', pace,
    paceRatio: expected ? (cashValue ?? 0) / expected : null,
  };
  // Pace chart: daily cumulative cash, last month's curve on this month's day axis (normalized for month
  // length), and the goal curve × month target
  if (tp?.daily_cash?.length && cash.monthTarget) {
    const dim = tr.days_in_month, pdim = tr.prior_days_in_month;
    const prior = tp.prior_daily_cash?.length
      ? Array.from({ length: dim }, (_, i) => tp.prior_daily_cash[Math.min(normalizedPriorDay(i + 1, dim, pdim), tp.prior_daily_cash.length) - 1])
      : null;
    const day = tp.daily_cash.length;
    cash.chart = {
      dim, day, daily: tp.daily_cash, prior, priorMonth: tr.prior_month, priorDim: pdim,
      curve, goal: curve.map((g) => g * cash.monthTarget),
      priorSameDay: prior ? prior[day - 1] : null,
    };
    // A trimmed card (Nov 2026 Monday, ends Saturday) keeps the pull's full daily cash: the current week's
    // "so far" counts the days after the card's last day (Sunday belongs to Week 2)
    if (ed.tracker_key) cash.chart.dataDaily = data.trackers[ed.tracker_key]?.closers?.[k]?.daily_cash ?? null;
  }

  // Closes this month (Close 1); a trimmed window counts the per-day closes up to its last day
  const closes = { actual: ed.tracker_key ? closesTo(data, k, monthStart, ed.through_key) : mtd[CLOSES] };

  // Live calls target to date at the window's last day (the same day as goal to date), everyone with a card
  if (monthKey) {
    live.target = liveTarget(monthKey, Number(ed.through_key.slice(3)));
    live.status = status(live.value, live.target);
  }

  const wkAct = act[monday ? 'wk' : 'tw'];
  const salesTrackerWeek = { booked: wkAct[CALLS], showed: wkAct[LIVE] };
  // This past week (or this week so far on Wednesday), for the line under each month-to-date tile
  const week = { closes: wkAct[CLOSES], rev: wkAct[REV] };
  const filled = { week: wk.filled, mtd: mtdBS.filled };
  // slotAvg is kept for the Weekly Scorecard table (each week's average slots)
  return { closer, edition, ed, salesTrackerWeek, week, filled, live, slotsMtd, slotAvg, slots, avgRevenue, cash, closes, newHire };
}

// The window a card covers. Monday and 1st-of-month cards cover full weeks of the Weekly Scorecard: their
// month to date ends at the last finished week, so every number on the card (cash, closes, live calls,
// average revenue, slots, goal to date, title date) lines up with the week rows (Sheila, Nov 9). From Dec
// 2026 weeks end on Sunday, the Monday card's last day, so nothing moves. In Nov 2026 (Sun-Sat weeks) a
// Monday card ends on Saturday, and Sunday counts toward the next week (first seen on Wednesday's card).
// A trimmed edition keeps the pull's key in `tracker_key` and the data's last day in `data_through_key`.
export function cardEdition(data, edition) {
  const ed = data.editions[edition];
  if (edition === 'wednesday' || !ed) return ed;
  const through = data.trackers?.[ed.through_key]?.through;
  if (!through) return ed;
  const [y, mo] = through.split('-').map(Number);
  const mk = through.slice(0, 7), day = Number(ed.through_key.slice(3));
  const ended = monthWeeks(y, mo - 1, daysIn(mk)).filter((w) => w.end <= day).at(-1);
  if (!ended || ended.end === day) return ed;
  return { ...ed, through_key: `${ed.through_key.slice(0, 3)}${String(ended.end).padStart(2, '0')}`,
    tracker_key: ed.through_key, data_through_key: ed.through_key };
}

// The tracker pull for an edition's window (keyed by its last day, "MM-DD"). For a trimmed window
// (cardEdition) each closer's cash and daily cash are cut at the window's last day.
export function trackerFor(data, ed) {
  const t = data.trackers?.[ed.tracker_key ?? ed.through_key] ?? null;
  if (!t || !ed.tracker_key) return t;
  const cut = Number(ed.through_key.slice(3));
  const closers = Object.fromEntries(Object.entries(t.closers ?? {}).map(([k, c]) => [k, c.daily_cash?.length
    ? { ...c, cash: c.daily_cash[Math.min(cut, c.daily_cash.length) - 1], daily_cash: c.daily_cash.slice(0, cut) } : c]));
  return { ...t, through: `${t.through.slice(0, 8)}${String(cut).padStart(2, '0')}`, closers };
}

// Last month's day that matches `day` this month, scaled for month length (the tracker's same-day MoM)
const normalizedPriorDay = (day, dim, pdim) => Math.min(pdim, Math.max(1, Math.round((day * pdim) / dim)));

// Team medians over fully ramped closers (for the management view; live calls have their own target, liveTarget)
export function withTeam(metrics) {
  const ramped = metrics.filter((m) => !m.newHire);
  const team = {
    pace: median(ramped.map((m) => m.cash.paceRatio)),
    cash: median(ramped.map((m) => m.cash.value)),
    live: median(ramped.map((m) => m.live.value)),
    slotsMtd: median(ramped.map((m) => m.slotsMtd.value)),
    slots: median(ramped.map((m) => m.slots.value)),
    avgRevenue: median(ramped.map((m) => m.avgRevenue.value)),
    closes: median(ramped.map((m) => m.closes.actual)),
  };
  for (const m of metrics) {
    m.team = team;
  }
  return team;
}

export function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
}

// Things Sheila should see on every run; never shown to closers
export function runFlags(data, metrics, edition) {
  const flags = [];
  const ed = data.editions[edition];
  const card = cardEdition(data, edition);
  if (card?.tracker_key) flags.push(`Cards cover month to date through ${card.through_key} (the end of the last finished week), not ${ed.through_key}: activity on ${nextDay(card.through_key)} to ${ed.through_key} counts toward the next week. Use that date in the DM line.`);
  for (const m of metrics) {
    const k = m.closer.key;
    const st = m.salesTrackerWeek;
    if (m.live.source === 'none') flags.push(`${k}: no Call Reviewer rows (eod.closer_day_final) this month; live calls, closes and revenue read as zero.`);
    if (m.live.source === 'sales_tracker') flags.push(`${k}: no EOD reports at all, booked/showed taken from the Sales Tracker.`);
    else if (m.filled.week.length) flags.push(`${k}: no EOD report for ${m.filled.week.join(', ')}; filled from the Sales Tracker.`);
    if (m.live.source === 'eod' && (st.booked !== m.live.booked || st.showed !== m.live.week)) {
      flags.push(`${k}: week totals (EOD + fills) ${m.live.booked} booked / ${m.live.week} showed, Sales Tracker alone ${st.booked} / ${st.showed}.`);
    }
    const mtdFills = m.filled.mtd.filter((d) => !m.filled.week.includes(d));
    if (m.live.source === 'eod' && mtdFills.length) flags.push(`${k}: month to date also filled from the Sales Tracker on ${mtdFills.join(', ')}.`);
    const inferred = (data.eod_inferred?.[k] ?? []).filter((d) => d >= ed.week_days[0] && d <= ed.through_key);
    if (inferred.length) flags.push(`${k}: EOD "showed" left blank on ${inferred.join(', ')}; filled in as booked minus no-shows, cancels and reschedules.`);
    if (m.slots.value != null && m.slots.booked == null) flags.push(`${k}: no Calendly booked-call count for ${ed.slots_post_day}; slots show open start times only.`);
    if (card?.tracker_key && m.cash.source !== 'tracker' && m.cash.value) flags.push(`${k}: not in the 2M tracker, so cash ($${m.cash.value.toLocaleString('en-US')}) is Call Reviewer's (eod.closer_day_final cash) through ${ed.through_key} and could not be cut at ${card.through_key}.`);
    const ar = m.avgRevenue;
    if (ar.source === 'sales_tracker' && (ar.closes !== ar.crCloses || ar.rev !== ar.crRev)) {
      flags.push(`${k}: average revenue from the Sales Tracker, ${ar.closes} closes / $${ar.rev.toLocaleString('en-US')} revenue generated; Call Reviewer has ${ar.crCloses} / ${ar.crRev == null ? 'no number' : '$' + ar.crRev.toLocaleString('en-US')}.`);
    }
    if (m.avgRevenue.uncut) flags.push(`${k}: closed on a day after ${card.through_key} and the snapshot has no daily_rev, so average revenue is left blank.`);
    if (!card?.tracker_key && m.cash.source === 'tracker' && m.cash.salesTrackerCash !== m.cash.value) {
      flags.push(`${k}: cash through ${ed.through} is $${m.cash.value?.toLocaleString('en-US')} in the tracker, $${m.cash.salesTrackerCash?.toLocaleString('en-US')} in Call Reviewer.`);
    }
    if (!m.cash.monthTarget && !m.newHire) flags.push(`${k}: no closer target for ${m.cash.targetsMonth ?? 'this month'} in data/targets; card shows no goal.`);
  }
  const stMonth = trackerFor(data, ed)?.through?.slice(0, 7);
  if (!data.st_revenue) flags.push('Average revenue is from Call Reviewer: no Sales Tracker pull in the snapshot (run src/st-revenue.mjs).');
  else {
    if (stMonth && data.st_revenue.month !== stMonth) flags.push(`Sales Tracker pull is for ${data.st_revenue.month}, the cards cover ${stMonth}: average revenue is from Call Reviewer.`);
    if (data.st_revenue.missing?.length) flags.push(`No Sales Tracker row this month (average revenue blank): ${data.st_revenue.missing.join(', ')}.`);
    if (data.st_revenue.unmatched?.length) flags.push(`Sales Tracker rows matching no roster closer (left out): ${data.st_revenue.unmatched.join(', ')}.`);
  }
  if (!data.eod_source) flags.push('Live calls, closes and revenue are not from Call Reviewer (no eod_source in the snapshot): run src/eod-supabase.mjs before sending.');
  else {
    if (data.eod_source.recount_pending?.length) flags.push(`Call Reviewer recount pending (counts may still change): ${data.eod_source.recount_pending.join(', ')}.`);
    if (data.eod_source.unmatched_closers?.length) flags.push(`In Call Reviewer but not on the roster (no card): ${data.eod_source.unmatched_closers.join(', ')}.`);
  }
  const t = trackerFor(data, ed);
  if (!t) flags.push(`Cash: no tracker pull through ${ed.through}; cash taken from Call Reviewer and the pace chart left out.`);
  else {
    if (t.all_checks_pass === false) flags.push(`Tracker checks failed: ${t.failed_checks.join('; ') || 'see /api/read/closers'}.`);
    if (t.unmatched?.length) flags.push(`Tracker has no row for ${t.unmatched.join(', ')}; their cash comes from Call Reviewer.`);
    const mk = t.through.slice(0, 7);
    for (const problem of checkTargets(targetsFor(data, mk), mk)) flags.push(`Closer targets: ${problem}.`);
    if (edition === 'monthly') for (const problem of checkTargets(targetsFor(data, nextMonthKey(mk)), nextMonthKey(mk))) flags.push(`Next month's plan left off the cards: ${problem}.`);
  }
  return flags;
}

export const fmtPct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
export const fmtMoney = (v, short = false) => {
  if (v == null) return '–';
  if (short && Math.abs(v) >= 1000) return `$${(v / 1000).toFixed(v % 1000 === 0 || v >= 100000 ? 0 : 1)}K`;
  return `$${Math.round(v).toLocaleString('en-US')}`;
};

// Close 1 per day ("MM-DD"), summed over [from, to]
function closesTo(data, key, from, to) {
  return Object.entries(data.daily_closes?.[key] ?? {}).filter(([d]) => d >= from && d <= to).reduce((a, [, n]) => a + n, 0);
}
const nextDay = (mmdd) => `${mmdd.slice(0, 3)}${String(Number(mmdd.slice(3)) + 1).padStart(2, '0')}`;
