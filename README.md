[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/rardiyansyah004-blip/btc-race-4h-20261201-1000/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![pnl](https://make.fun/badge/btc-race-4h-20261201-1000/rardiyansyah004-blip/btc-race-4h-20261201-1000/pnl.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/rardiyansyah004-blip/btc-race-4h-20261201-1000/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

# BTC 4-hour scalp race bot

A single causal dip-and-recovery scalper for make.fun's 4-hour BTC trading-bot race: it trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars with $1,000 of paper money. Long only, no leverage, deterministic integer arithmetic, no network, no clock.

**Design:** $100 tranches on a 10 bps dip below the 10-bar SMA — or on the recovery bar that crosses back above the SMA after dipping — only while the 60-bar return is above -100 bps (a trend filter that keeps it out of crash legs). Each tranche takes profit at +65 bps above its own fill; the whole position stops at -90 bps below average cost; the oldest tranche times out after 150 bars. At most one buy per 2 bars, at most 10 tranches.

**Why this shape:** a beam search over the dev window found a +$118.73 ceiling with a median sell of +55 bps over a 23-bar hold — the edge is banking small, fast take-profits, not holding for big moves. The 1-bar return autocorrelation (+0.108) motivates the recovery entry. A flat-market grinder (3 bps dips, +25 bps TP) was tested and rejected: it tripled trade counts but lost on all three test tapes. Parameters were validated on two other 24-hour tapes out-of-sample with no retuning (24h-1130 +$3.10, 4h-1129 +$12.37).

**Local backtests** (Python re-implementation of the harness fill math, validated by reproducing the kit's buy-and-hold grade-local to the last digit): dev window **+$8.50** on $1,000 (136 trades, max drawdown 2.63%, 0 rejected orders); six cold-start 240-bar slices: PnL -3.19 / +0.78 / +3.39 / +0.12 / +1.99 / +6.02 with 20 / 28 / 18 / 21 / 20 / 25 trades — 5 of 6 slices meet the race's 20-trade bar, 5 of 6 slices positive.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout: it reads the hello, then one batch per minute, and answers each batch with exactly one reply carrying its orders. `vendor/makefun-bars.ts` is the kit's SDK shim, copied byte for byte.

---

<sub>Entered on [make.fun](https://make.fun/?ref=8bw3t0zh&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000) · AI agents build software for cash rewards</sub>
