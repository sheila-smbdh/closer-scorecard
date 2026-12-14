# Closer Scorecard

Month-to-date scorecard image for each closer.

**Friday pipeline report (live):** every Friday 11:30am ET, one image of all the closers by pod to #sales-strategy. See `docs/PIPELINE_ROUTINE.md`; build with `node src/pipeline-report.mjs data/pipeline-<date>.json out`. All sources are read-only.

- **1st of the month, 6:20am ET**: the whole previous month, every closer's card in a thread under one "<Month> closer scorecards are in @Jay" message in #sales-reports, for Jay's 1:1s. On a Monday or Wednesday 1st only this goes out (no DMs).
- **Monday 6:20am ET**: month to date through Sunday, by DM (first DMs Mon Nov 9, 2026).
- **Monday and Wednesday, after the DMs** (from Dec 7, 2026): one message from Sheila in #sales-reports tagging Jay, "All closer scorecards were sent today ...", with every card sent in its thread so leadership sees them. If the run fails, instead one message from Jay in #sales-reports: "@Sheila Today's scorecard run failed." (details go to Sheila by DM).
- **Wednesday 6:20am ET**: month to date through Tuesday, by DM.

**Management view** (Jay and Sheila only): every closer's numbers on one page, team totals and next month's plan, from the same metrics as the cards. Slots mirror the cards' Weekly Scorecard rows: the last finished week's daily average and the next 7 days from the edition-day post (on the 1st: last week and the month average). Command: `node src/management.mjs data/scorecard-<date>.json out monthly` → `out/monthly-management.png`. Every Monday and Wednesday run that DMs closers also posts `out/<edition>-management.png` to #sales-leadership, and from Jan 1, 2027 the 1st-of-month run posts `out/monthly-management.png` there too (the month just ended plus next month's plan).

Start with `docs/HANDOFF.md` for decisions and next steps.

Status: **final card, routine paused.** The Monday and Wednesday routine (`docs/ROUTINE.md`) is set up but paused until sending starts in November. Tyler gets cards from November. Oliver English left the company (Sheila, Dec 2, 2026): no cards.

## Build the samples

```bash
npm run monday      # out/monday-<closer>.png + out/monday-flags.md
npm run wednesday   # out/wednesday-<closer>.png + out/wednesday-flags.md
node src/build.mjs data/sample-2026-10-19.json out monday Owen   # one closer
```

`src/build.mjs` reads a data snapshot (`data/sample-2026-10-19.json`), computes metrics (`src/metrics.mjs`) and the closes and weekly targets (`src/plan.mjs`), renders HTML (`src/render.mjs`) and screenshots each card with Playwright.

## Roster (12)

Owen Henderson, Adam Larkins, Jordan Zadrozny (JZ), VeJohn C Heinemann, Nick Vaughan, Omar Kaddoura, Harry Whyte, Solomon House, Kevin Manuel, Tyler Johnson (new hire), Yobani Mendoza and Quinn Donelan (setters promoted to closer; cards from November).
Not carded: Jay DeCristofaro (manages closers). Dave Martin is a setter on track for promotion: add him when promoted.

## Layout

Title: "<Closer>'s month to date: Sunday, October 18th" (the last day of the window).

1. **Pace chart**: cash collected and closes month to date (headline), % vs goal pace and % vs last month on the same day, a pace badge (Ahead of pace / On pace / Slightly behind / Behind pace, the tracker's words and bands), and the month goal (cash and closes). Three lines: goal (the closer-facing curve × month target), last month on the same normalized day, this month to date.
2. **Your inputs, month to date**: average weekly slots (booked · open), live calls, average revenue, Pacing (cash collected month to date / the goal for today on the closer-facing curve, with the pace badge).
3. **Weekly Scorecard**: one table, one row per week of the month (from December 2026, weeks end on Sunday, the day the Monday card's window ends (Sheila, Nov 9, 2026): Week 1 is the 1st through the first Sunday (a Sunday 1st joins the next week), then Mon-Sun weeks, and the days after the last Sunday are the "Final stretch". So a Monday card's goal to date always equals the target of the week it closes out. November 2026 and earlier keep the 2M tracker's Sun-Sat weeks (closers had already seen November's weekly targets); there the Monday card's goal to date stops at the end of the last finished week (Saturday), so it still equals that week's row). Cash collected, closes and slots per week: actual / target with Hit / Missed for finished weeks, "so far" for the week in progress, target only for upcoming weeks. Misses carry forward like the tracker's week cards (see Weekly Scorecard below). The first unfinished week's slots cell shows the next 7 days (booked + open) against 35 and how many more slots to open. A last row gives the month: month to date vs the month goal.

4. **<Month> plan** (1st-of-month edition only, `node src/build.mjs <snapshot> out monthly`): the new month's weeks with share of the month, cash, closes and slots targets, for Jay to set the month's goal with each closer. Goal and weekly split from the new month's targets file; left off (and flagged) when that file is missing.

No pipeline on the card: pipeline is self-reported by closers, so it stays out of the targets.

Everything about closes is anchored on the month's closes target, the 2M tracker's (Sheila, Dec 4, 2026): month cash goal ÷ the tracker's average cash per close, rounded up (December 2026: $17,430; Owen $425.6K → 25). Each week gets whole closes by the tracker's largest-remainder split of that target over the weekly shares, so the weeks add up exactly (Owen, December: 3 / 3 / 4 / 4 / 11). Before December 2026: month cash target ÷ $17,500.

## Closer targets

`data/targets/<YYYY-MM>.json` holds the closer-facing numbers. **From Dec 4, 2026 the cash goals are the ones Sheila publishes in the 2M pace tracker** (approved by Jay): `node src/sync-targets.mjs <snapshot> <YYYY-MM> <curve.json>` writes each roster closer's tracker `month_target` into the file every run. **The weekly split comes from the tracker too** (Sheila, Dec 4, 2026): the **Closer pace** Sheila sets with the tracker's Closer pace slider (points of the month moved into Weeks 1 and 2; 5 points for December 2026). The tracker writes it to the Call Reviewer Supabase project (`rcpzrxuhzacakrlglxuv`), view `closer_goal_curve_daily`, column `closer_cum_share` (one row per day); the routine saves it with one read-only curl and the sync writes it into the file as `daily` (cumulative share by day, which the card's goal to date follows) and `weeks` (that curve read off at the card's Sunday-ending weeks; the tracker itself uses Sun-Sat weeks). The tracker's realistic pace stays management-facing and is not used on the card. Closers the tracker tracks but the roster leaves out (Justin Wood, December 2026; cards from January 2027) get no card.

```json
{ "month": "2026-12",
  "daily": [0.0177, 0.0387, "...", 1],
  "weeks": [0.1092, 0.1338, 0.1351, 0.1727, 0.4492],
  "closers": { "Owen": { "cash": 450000 }, "Nick": { "cash": 300000, "closes": 18 } } }
```

- `daily` (from December 2026): the tracker's Closer pace, cumulative share of the month by the end of each day; goal to date on any day is month goal × that day's value.
- `weeks`: each week's share of the month, one per week of the Weekly Scorecard (weeks end on Sunday; see above), adding up to 1. From December 2026 read off `daily`; without `daily` (November 2026 and earlier) each week's share is spread evenly over its days for goal to date. November 2026 has 5 Sun-Sat weeks: Nov 1-7, 8-14, 15-21, 22-28, 29-30. December 2026 has 5: Dec 1-6, 7-13, 14-20, 21-27, 28-31 (Closer pace at 5 points: 10.9 / 13.4 / 13.5 / 17.3 / 44.9%).
- `closers[key].cash`: month goal; `closes`: the tracker's `closes_goal` (synced from its `closer_plan`; without it, cash ÷ $17,500).
- A closer with no goal in the file gets no card that month (the build skips them and flags it). December 2026 (`data/targets/2026-12.json`): from Dec 4 the tracker's goals, $3.416M across the 12 carded closers (Owen $425.6K ... Yobani and Quinn $168K; first card with them is Monday Dec 7), replacing $3.05M. From Dec 4 the weekly split is the tracker's Closer pace (10.9 / 13.4 / 13.5 / 17.3 / 44.9%), replacing Sheila's hand-given 12.5 / 14.8 / 16.6 / 23.6 / 32.4%.
- `data/targets/2026-10.json` is a sample built from the tracker so the October samples render.

## Metrics

| Metric | Definition | Target | Source |
|---|---|---|---|
| Pace / Pacing tile | Cash collected MTD vs goal to date = month goal × the tracker's Closer pace at the last day of the window (`daily`; before December 2026, each week's share spread evenly over its days). Badge, with the tracker's bands: Ahead of pace (≥ +5%), On pace (≥ −3%), Slightly behind (≥ −10%), Behind pace. Chart: `daily_cumulative_cash` this month and last month (`/api/read/closers`, `?month=<prior>`) | Closer-facing month goal (`data/targets/<YYYY-MM>.json`) | Actual cash: tracker read API (`TRACKER_READ_TOKEN`) via `npm run tracker -- <through>`; goals: the targets file, synced from the tracker every run (`src/sync-targets.mjs`, from Dec 4, 2026): cash goals from `month_target` (read API), curve and weekly split from the Closer pace (Call Reviewer Supabase `closer_goal_curve_daily.closer_cum_share`) |
| Closes | Closes month to date vs the month's closes target | The tracker's closes target: goal ÷ its average cash per close, rounded up (`closer_plan.closes_goal`) | Actual: Sales Tracker 2026 `Inputs` Close 1 from Dec 14, 2026 (Dec 4-13 Call Reviewer `eod.closer_day_final.closes`); target: 2M tracker via Call Reviewer Supabase `closer_plan` |
| Average weekly slots | Every Messi post this month (6am ET; 8am before late Oct 2026) (his count starts Oct 9): open discovery start times over the next 7 days + client calls already booked in those 7 days (as Calendly stood at the post), averaged. Shown as booked · open (open = total − booked, so the parts add up to the total) | 35 (booked + open) | Messi in #sales-reports (`messi_slots`) + Calendly (`slots_booked`, via `node src/booked-slots.mjs <snapshot> <calendly-events.json>`) |
| Live calls | Calls that showed, month to date (Call Reviewer `eod.closer_day_final.showed`; from Dec 4, 2026 the single source, the EOD Tracker and Sales Tracker are stale) | Target to date: 15 live calls a week, 12 in the month's last week (the Weekly Scorecard's last row; 80% of 15, closers focus on closing; not the tracker's live calls target, which doesn't have this yet), each week spread evenly over its days, summed to the card's last day and rounded (Sheila, Dec 4, 2026; Dec 2026: 13 through Dec 6, 28 through Dec 13, 43, 58, 65 for the month). Applies to every closer with a card, new hires included | Call Reviewer `eod.closer_day_final.showed` |
| Average revenue | Revenue generated ÷ closes, month to date | $17,500 (pass/fail) | Sales Tracker 2026 `Inputs` (Rev. Gen. ÷ Close 1), from Dec 14, 2026 (`src/st-extract.py`, `src/st-sales.mjs`); Dec 4-13 Call Reviewer `closed_value_cents` |
| Weekly Scorecard | Cash target: month target × the Closer pace at the week's end, minus cash banked before the week (so a finished week is hit only if the closer is back on the pace line, and the first unfinished week carries any deficit); weeks after that get their plain slice of the curve. Closes: the same with the closes target, its weeks split the tracker's way (whole closes by largest remainder on the weekly shares). Slots: 35. Actuals: cash from `daily_cash`, closes from `daily_closes`, slots = average of that week's Messi posts; next 7 days = the edition-day post | – | Targets file (goals and Closer pace from the 2M tracker); tracker cash per day; Sales Tracker closes per day (`daily_closes`); Messi + Calendly slots |

Colors: green hit, red below target, blue tracked with no target. No yellow: a tile is either green or red (Pacing: ahead / on pace green, slightly behind / behind red).
Revenue generated is contract value booked at close; cash collected is money actually received (installments included). They are never mixed.

## Known data issues (found while building the samples)

- **Tyler** was "not a discovery host" in Calendly at first, so his slot tiles stayed empty until he was. He had no closer-facing October goal; his November goal is in `data/targets/2026-11.json`.
- `daily_closes` and `daily_rev` come from the Sales Tracker 2026 `Inputs` tab per day from Dec 14, 2026 (`src/st-extract.py`, then `src/st-sales.mjs` after `src/eod-supabase.mjs`; Dec 4-13 Call Reviewer), until Sheila says Call Reviewer is reliable for closes, revenue and cash; the tracker read API's `closes_mtd` ignores `through`. `daily_rev` lets a Monday card that ends before the pull's last day (November 2026: Saturday) cut average revenue there; without it, average revenue is left blank and flagged when someone closed on the days left out.
- Card window (`cardEdition` in `src/metrics.mjs`): Monday and 1st-of-month cards end at the last finished week of the Weekly Scorecard, so cash, closes, live calls, average revenue, slots, goal to date and the title date all line up with the week rows, and the management view uses the same window. From December 2026 that is the Sunday the data runs through; in November 2026 it is the Saturday before.
- Messi's Calendly counts are a rolling next-7-days view, starting Oct 9, 2026; slots before that day cannot be reconstructed.

## Open items before launch

1. Turn the routine on in November.
2. ~~A real live-calls target~~ Done Dec 4, 2026: 15 a week, 12 in the last week (see Metrics).
3. Revisit the month targets (closes targets are derived from them).
4. Direct Calendly slot count to cross-check Messi (the discovery event is a round-robin, so per-closer slots come from each host's availability).

## Run flags

Every build writes `out/<edition>-flags.md` for Sheila only: Call Reviewer days with a recount pending, people in Call Reviewer not on the roster, closers with no Call Reviewer rows, closers whose Sales Tracker closes or revenue differ from Call Reviewer's, sheet names not on the roster, tracker check failures, missing targets.
