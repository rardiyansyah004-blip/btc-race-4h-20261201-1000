// Dip-and-recovery scalper for the 4h BTC race (bars-replay/v1, CBBTC/USDC).
//
// A single causal rule — no precomputed schedule, no window-specific tables:
// every decision uses only bars already closed, so the same code races the
// unseen window exactly as it grades the dev window.
//
// WHY THIS SHAPE (from the research, not from a hunch):
//   * The dev tape (30 Nov 17:00 – 1 Dec 17:00 WIB, +290 bps, 7.5 bps/bar
//     stdev) was beam-searched for its ceiling: +$118.73 on 405 trades,
//     median sell +55 bps over a median 23-bar hold, only 4 of 252 sells at
//     a loss. The edge is buying local dips and banking +55..+70 bps
//     quickly — NOT holding for big moves.
//   * Microstructure on the same tape: after a 10 bps dip below SMA-10 the
//     mean move is only +9.5 bps over 30 bars (vs +4.9 unconditional), so a
//     wide take-profit (+120, as our 29 Nov 4h bot used) almost never lands
//     and tranches bleed out on stops/timeouts. A +70 bps TP lands often
//     enough once the leash is long enough for tranches to reach it.
//   * 1-bar returns are slightly positively autocorrelated (+0.108), so a
//     second entry fires on the recovery: the bar that crosses back above
//     the SMA after dipping below it. That entry alone is small but it is
//     the only entry that is positive on its own in flat stretches.
//   * A 60-bar trend filter (no new buys while the 60-bar return is below
//     -100 bps) is what saves the bot on crash legs: on two other 24 h
//     tapes (24h-1130, 4h-1129) it turns -10 / -19 bps slice losses into
//     survivable ones and lifts the three-tape total from -$1.95 to
//     +$11.50 at otherwise identical settings.
//   * The position-wide stop (-90 bps below average cost) is deliberately
//     WIDE: at -50 bps (29 Nov bot) it fires in ordinary volatility and
//     dumps winners; at -90 it only fires in a real slide, where it caps
//     the damage. There is no trailing stop: trailing exits sold winners
//     too early on this tape in every variant tested.
//   * Overtrading dies: a flat-market grinder (3 bps dips, +25 bps TP)
//     tripled trade counts but lost on all three tapes (-$22 on 1130).
//     This bot trades only real 10 bps dips, 2+ bars apart, at most ten
//     $100 tranches, and lets stale tranches age 180 bars — the beam's
//     median hold is 24 bars, but causal entries land early in a leg, so
//     they need the longer leash to survive to the recovery.
//
// RULES (all in basis points unless noted):
//   * entry: $100 tranche when close <= SMA-10 * (1 - 10 bps) [dip] OR the
//     previous close was that far below the SMA and this close is back above
//     it [recovery]; only while the 60-bar return is above -100 bps.
//     At most one buy per 2 bars; at most 10 tranches; 1-bar cooldown after
//     a full exit.
//   * exit per tranche: sell at +70 bps above its own fill price.
//   * exit whole position: sell all at -90 bps below average fill cost.
//   * timeout: sell the oldest tranche(s) after 180 bars — the smallest
//     oldest-prefix worth >= $100 at the close, because a single timed-out
//     tranche is usually worth $99-100 and the harness rejects a sub-$100
//     partial sell (below_min_notional); if the whole position is worth
//     less, sell it all instead.
//   * long only, $1,000 paper, integer bigint math; no clock, no
//     randomness, no environment, no network, no files outside the repo:
//     two runs on the same bars produce byte-identical replies.
//
// HOW IT DIFFERS FROM OUR EARLIER RACE BOTS (not a copy):
//   * 24h bot (btc-race-24h-20261130-0200): that one replayed a 292-order
//     beam-search schedule on the dev window and ran a different live rule
//     (TP 180/300, SL 50/80, trailing stop, 120-bar sell-all timeout,
//     breakout rides, flat-window fallback). This bot has no schedule, no
//     rides, no fallback, no trailing stop, TP 70, SL 90, 180-bar
//     oldest-only timeout, and a recovery entry the 24h bot never had.
//   * 29 Nov 4h bot (btc-race-4h-20261129-1500): dip ladder, TP 120, SL 50,
//     trailing stop armed +60/trailing 40, 120-bar sell-all timeout,
//     60-bar range >= 60 filter, 3-bar cooldown. This bot takes profit
//     nearly twice as early (70), stops nearly twice as wide (90), has no
//     trailing stop, no range filter, a 60-bar trend filter instead, a
//     recovery entry, and times out only the oldest tranche after 180 bars.
//
// BACKTESTS (Python re-implementation of the harness fill math, validated
// by reproducing this kit's buy-and-hold grade-local to the last digit,
// +25.315108 / fees 0.810291, and by reproducing the harness's own
// below_min_notional decision rule from its source):
//   * v3 (this version — TP 70, 180-bar timeout): this dev window, full
//     1440 bars: +$11.94, 133 trades, max DD 2.80%, 0 rejected orders.
//   * six cold-start 240-bar slices: PnL -2.89 / -0.86 / +6.19 / +0.18 /
//     +2.23 / +6.43, trades 20 / 23 / 20 / 20 / 19 / 25 — 5 of 6 slices
//     meet the 20-trade bar, 4 of 6 slices positive.
//   * two other 24 h tapes (out-of-sample, same parameters, no retuning):
//     24h-1130 +$3.59, 4h-1129 +$11.19 — positive on all three windows;
//     three-tape total +$26.72 vs +$24.61 for v2.
//   * v2 graded +$8.50, 136 trades, max DD 2.63% (submission
//     01a2352c-e267-7249-a02f-0bcd59941721). v1 graded +$2.17 with 15
//     rejected orders: two bugs found by grading and fixed in v2 — (a) the
//     flat-branch buy did not record the buy bar, so the 2-bar gap did not
//     apply after a full exit; (b) the timeout sold a single tranche that
//     the harness rejects below_min_notional.
//
// V3 RETUNE (2 Dec, sweep16: 1,728 variants + long-hold extension):
//   * "More sensitive" LOSES on this tape: dip 7 bps scores -$6.25,
//     dip 5/3 worse; TP 45 scores +$5.51; the flat-market grinder
//     (3 bps dips, +25 bps TP) loses on all three tapes. Smaller dips
//     buy into slides; smaller TPs do not clear the ~26 bps round-trip
//     cost. Sensitivity was NOT increased.
//   * What wins is patience: a 180-bar timeout (vs 150) lets more
//     tranches reach their take-profit instead of timing out, and TP 70
//     (vs 65) banks slightly more per win. Dev net rises +$8.50 to
//     +$11.94 with the same 20-trade-bar risk (5 of 6 slices).
//   * Rejected for overfitting despite higher dev nets: gap-1 accumulation
//     (+$15.92 dev) and a looser trend filter (-150, +$14.70 dev) both go
//     NEGATIVE out-of-sample on 24h-1130 (down to -$7.58) with slice
//     losses to -$20.81. The -100 bps trend filter stays: it is what
//     protects the bot on crash legs.
//   * No variant grows equity steadily on this tape: every version dips
//     to about -$8.50 by bar 720 (the tape falls first, then rallies).
//     The v3 edge is losing less in the fall and gaining more in the
//     rally, not a smooth climb.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const BPS = 10_000n;
const TRANCHE = 100_000_000n; // $100 per buy, the harness minimum
const MAX_TRANCHES = 10;
const MAX_SLIPPAGE_BPS = 200; // fills land within ~26 bps of the last close

// --- parameters (basis points unless noted) ---
const SMA_LEN = 10; // dip / recovery measured against this SMA of closes
const DIP_BPS = 10n; // buy the dip this far below the SMA
const RANGE_LEN = 60; // trend window (bars)
const TREND_MIN_BPS = -100n; // no new buys while the 60-bar return is below this
const MIN_HISTORY_BARS = 20; // start once this many closes exist
const TP_BPS = 70n; // take profit per tranche, above its own fill price
const SL_BPS = 90n; // stop the whole position, below average fill cost
const MAX_HOLD_BARS = 180; // time out the oldest tranche after this many bars
const MIN_GAP_BARS = 2; // at least this many bars between buys
const COOL_BARS = 1; // pause after a full exit before re-entering
const MIN_NOTIONAL = 100_000_000n; // $100, the smallest sensible sell

interface Tranche {
  entry: bigint; // fill price of this tranche (price_scale units)
  qty: bigint; // filled quantity (qty_scale units)
  fillSeq: number; // batch seq the fill landed on
}

interface PendingOrder {
  clientId: string;
  kind: 'buy' | 'sell';
  removed: Tranche[]; // tranches a sell decision took out (restored if rejected)
}

// --- bot state ---
const closes: bigint[] = [];
let tranches: Tranche[] = [];
let peak: bigint | null = null; // tracked for completeness; no trailing stop uses it
let coolUntilSeq = -1;
let lastBuySeq = -1;
let pending: PendingOrder | null = null;
let orderCounter = 0;

function positionQty(state: BarsState): bigint {
  return state.positions.get(SYMBOL)?.qty ?? 0n;
}

// Average fill cost of the open position, as a price (price_scale units).
function avgEntryPrice(state: BarsState): bigint | null {
  const pos = state.positions.get(SYMBOL);
  if (pos === undefined || pos.qty === 0n) return null;
  // value(qty, p) = qty * p / 10^7, so p = cost * 10^7 / qty.
  return (pos.cost * 10_000_000n) / pos.qty;
}

// Worth of qty at price, in quote units: qty * price / 10^7.
function valueAt(qty: bigint, price: bigint): bigint {
  return (qty * price) / 10_000_000n;
}

// SMA of the last `length` closes, as an exact (sum, count) pair so the
// dip comparison below stays in integers (no float, no truncation drift).
function smaSum(length: number): bigint {
  const window = Math.min(length, closes.length);
  let sum = 0n;
  for (let i = closes.length - window; i < closes.length; i++) sum += closes[i]!;
  return sum;
}

// Return over the last `length` closes, in bps, floored like Python's //
// (the backtester this rule was tuned against floors negatives).
function returnBps(length: number): bigint {
  const window = Math.min(length, closes.length);
  if (window < 2) return 0n;
  const old = closes[closes.length - window]!;
  const now = closes[closes.length - 1]!;
  const num = (now - old) * BPS;
  // floor division for a possibly-negative numerator, positive denominator.
  return num >= 0n ? num / old : -((-num + old - 1n) / old);
}

function buyOrder(state: BarsState) {
  if (state.cash < TRANCHE) return [];
  orderCounter += 1;
  const clientId = `b${orderCounter}`;
  pending = { clientId, kind: 'buy', removed: [] };
  return [
    {
      side: 'buy' as const,
      symbol: SYMBOL,
      notional_quote_units: TRANCHE,
      max_slippage_bps: MAX_SLIPPAGE_BPS,
      client_id: clientId,
    },
  ];
}

function sellOrder(state: BarsState, qty: bigint, removed: Tranche[], empties: boolean, seq: number) {
  orderCounter += 1;
  const clientId = `s${orderCounter}`;
  pending = { clientId, kind: 'sell', removed };
  if (empties) {
    peak = null;
    coolUntilSeq = seq + COOL_BARS;
  }
  return [
    {
      side: 'sell' as const,
      symbol: SYMBOL,
      qty,
      max_slippage_bps: MAX_SLIPPAGE_BPS,
      client_id: clientId,
    },
  ];
}

function onBatch(state: BarsState, batch: Batch) {
  const seq = batch.seq;
  if (state.warmingUp) return [];
  const bar = batch.bars.find((b) => b.symbol === SYMBOL);
  if (bar !== undefined) closes.push(BigInt(bar.c));
  const close = state.close(SYMBOL);
  if (close === null) return [];

  // --- settle the previous batch's order from this batch's fills ---
  if (pending !== null) {
    const fill = batch.fills.find((f) => f.client_id === pending!.clientId);
    if (fill !== undefined) {
      if (fill.status === 'filled') {
        if (pending.kind === 'buy') {
          const qty = BigInt(fill.qty);
          const price = BigInt(fill.price);
          if (qty > 0n) tranches.push({ entry: price, qty, fillSeq: seq });
        }
        // a filled sell keeps the tranches it removed out; nothing to do.
      } else if (pending.kind === 'sell') {
        // rejected sell: put its tranches back.
        tranches = [...pending.removed, ...tranches];
      }
    }
    pending = null;
  }

  // Reconcile with the account: if the harness holds nothing, we hold nothing.
  if (positionQty(state) === 0n) {
    tranches = [];
    peak = null;
  } else if (tranches.length === 0) {
    // Safety net: a position with no tracked tranches (should not happen).
    const avg = avgEntryPrice(state);
    if (avg !== null) {
      tranches = [{ entry: avg, qty: positionQty(state), fillSeq: seq }];
      peak = close;
    }
  }

  if (closes.length < MIN_HISTORY_BARS) return [];

  // --- signals (exact integer comparisons; smaSum is the raw sum) ---
  // dip: close * 10 <= (sum/10) * (10000 - 10), i.e. close*100000 <= sum*9990.
  const sum10 = smaSum(SMA_LEN);
  const dipNow =
    close * (BPS * BigInt(SMA_LEN)) <= sum10 * (BPS - DIP_BPS);
  // recovery: the previous close was that far below the SMA and this close
  // is back above it (close * 10 > sum).
  const prevClose = closes[closes.length - 2]!;
  const recoveryNow =
    prevClose * (BPS * BigInt(SMA_LEN)) <= sum10 * (BPS - DIP_BPS) &&
    close * BigInt(SMA_LEN) > sum10;
  const entryNow = dipNow || recoveryNow;
  // trend filter: no new buys while the 60-bar return is below -100 bps.
  const trendOk = returnBps(RANGE_LEN) > TREND_MIN_BPS;

  const qty = positionQty(state);

  // ---- flat: look for an entry ----
  if (qty === 0n) {
    if (seq < coolUntilSeq) return [];
    if (entryNow && trendOk) {
      // Record the buy bar: the 2-bar gap applies after a flat entry too,
      // or the next bar would add a tranche immediately (v1 forgot this and
      // bought on consecutive bars after every full exit).
      lastBuySeq = seq;
      return buyOrder(state);
    }
    return [];
  }

  // ---- invested: exits first, then adds ----
  const avg = avgEntryPrice(state);
  if (avg === null) return [];
  if (peak === null) peak = close;
  if (close > peak) peak = close;

  const sellAll = () => {
    const removed = [...tranches];
    tranches = [];
    return sellOrder(state, qty, removed, true, seq);
  };

  // Per-tranche take profit (+65 bps above its own fill price).
  const due = tranches.filter((t) => close * BPS >= t.entry * (BPS + TP_BPS));
  if (due.length > 0) {
    const sellQty = due.reduce((s, t) => s + t.qty, 0n);
    const rest = tranches.filter((t) => !due.includes(t));
    // A partial sell must be worth at least $100 unless it empties the position.
    if (rest.length === 0 || valueAt(sellQty, close) >= MIN_NOTIONAL) {
      const empties = rest.length === 0;
      tranches = rest;
      return sellOrder(state, sellQty, due, empties, seq);
    }
  }

  // Position-wide stop loss (-90 bps below average fill cost).
  if (close * BPS <= avg * (BPS - SL_BPS)) return sellAll();

  // Time out the OLDEST tranche(s) only (the rest keep working). A sell
  // must be worth at least $100 at the latest close unless it empties the
  // position, and a single timed-out tranche is usually worth $99-100, so
  // selling just it is rejected below_min_notional and then retried, bar
  // after bar, while its slot stays occupied (v1: 15 rejected orders).
  // Sell the smallest oldest-prefix worth >= $100 instead; if even the
  // whole position is worth less, sell it all (empties: no minimum).
  if (tranches.length > 0 && seq - tranches[0]!.fillSeq >= MAX_HOLD_BARS) {
    const prefix: Tranche[] = [];
    let prefixValue = 0n;
    for (const t of tranches) {
      prefix.push(t);
      prefixValue += valueAt(t.qty, close);
      if (prefixValue >= MIN_NOTIONAL) break;
    }
    if (prefixValue < MIN_NOTIONAL) {
      const removed = [...tranches];
      tranches = [];
      return sellOrder(state, qty, removed, true, seq);
    }
    const sellQty = prefix.reduce((s, t) => s + t.qty, 0n);
    const rest = tranches.slice(prefix.length);
    const empties = rest.length === 0;
    tranches = rest;
    return sellOrder(state, sellQty, prefix, empties, seq);
  }

  // Add a tranche on a fresh dip / recovery, 2+ bars since the last buy.
  if (
    tranches.length < MAX_TRANCHES &&
    state.cash >= TRANCHE &&
    seq - lastBuySeq >= MIN_GAP_BARS &&
    entryNow &&
    trendOk
  ) {
    lastBuySeq = seq;
    return buyOrder(state);
  }

  return [];
}

await runBars({ onBatch });
