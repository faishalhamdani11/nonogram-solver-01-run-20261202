# Nonogram Solver — make.fun bounty entry

[![make.fun bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/faishalhamdani11/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/faishalhamdani11/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

Bounty: https://make.fun/bounty/nonogram-solver-01-run-20261202

## What it does

`main.ts` (Node 22, no dependencies) reads every instance under
`MAKEFUN_INPUT_DIR` (`/input` by default) — each `<id>/puzzle.txt` holds
`<width> <height>`, then the row clues, then the column clues — and writes
`<id>/solution.txt` under `MAKEFUN_OUTPUT_DIR` (`/output` by default): one
line per row, `#` filled, `.` empty.

## How it solves

1. **Exact line solving** — for each row/column, a DP over run placements
   computes the cells that are filled (or empty) in every valid placement,
   plus the number of placements.
2. **Propagation** — forced cells cascade through crossing lines until a
   fixed point.
3. **Probing** — for unknown cells in low-placement lines, both values are
   tried with propagation: a contradiction forces the other value, and cells
   forced in both trials are forced outright. Repeated until no progress.
4. **DFS search** — branch on the first unknown cell of the line with the
   fewest placements, with propagation at every node.

The solver is deterministic: work is budgeted in line-solve operations
(never the clock), no randomness is used, and two executions write the same
bytes. Instances it cannot finish within budget are still answered in the
stated format with the best partial grid found.

## Practice set

On the kit's practice set (10 instances) it solves 6 of 10 — all of the
15–30 and 40–50 tiers — in about 13 seconds total, for a practice score of
600,000 (house baseline `line-guess 1.0.0`: 200,000 on the same set).

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see `LICENSE`.
