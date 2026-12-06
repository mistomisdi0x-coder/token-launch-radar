# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mistomisdi0x-coder/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mistomisdi0x-coder/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar ranks 198 pre-token DeFi protocols by implied launch value from a sealed DefiLlama snapshot, with a static dashboard, a detail view for every protocol, and a farm plan for each one.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

---

<sub>Entered on [make.fun](https://make.fun/?ref={referral_code}&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

## The model (radar-2)

```
peer_multiple  = median(mcap_usd / tvl_usd) over live-token protocols in the
                 same category (n >= 3), else the global median; clamped [0.05, 1.00]
growthMult     = 1 + clamp(change_7d, -60, 120) / 100 x 0.5
maturityMult   = 0.6 + min(age_days, 1095) / 1095 x 0.4
breadthMult    = 1 + 0.03 x min(chains - 1, 3)
implied        = max(1, round(tvl_usd x peer_multiple x growthMult x maturityMult x breadthMult))
```

The peer multiple is computed from the snapshot itself at runtime — no protocol
name is ever special-cased. Implied value is an estimate, not a price, and
"records no token" means DefiLlama records none, not proof that none exists.

The board covers the snapshot's full 40-protocol watchlist plus every other
rankable pre-token protocol: 198 rows. Each row carries a 6-step farm plan
derived from the protocol's own category, chains, TVL and age, with a cost and
a time per step.

`main.ts` (Node 22, standard library only) writes `out/board.json`,
`out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`.
It is deterministic: two runs write byte-identical output.

## Dashboard

`dashboard/` is a static page with no network: open `dashboard/index.html`
beside `data.js`. Search, category and chain filters, a watchlist-only toggle,
sortable columns, a detail view per protocol (model breakdown, an in-page
recompute that must match the board, and the farm plan) and a live-token tab
showing market caps as facts, not models.

## License

MIT — see LICENSE.
