// Nonogram solver: exact line solving (DP over placements) + propagation +
// probing (both-values trials with intersection) + DFS search.
// Deterministic: budgets are counted in line-solve operations, never the clock,
// and no randomness is used. Cells: 0 unknown, 1 filled, 2 empty.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? process.env.INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR ?? '/output';

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number);
  const clue = (l: string): number[] => (l.trim() === '0' || l.trim() === '' ? [] : l.trim().split(' ').map(Number));
  return {
    width: width!,
    height: height!,
    rows: lines.slice(1, 1 + height!).map(clue),
    cols: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

const COUNT_CAP = 1e12;

class Solver {
  W: number;
  H: number;
  rowClues: number[][];
  colClues: number[][];
  grid: Int8Array;
  rowWays: Float64Array;
  colWays: Float64Array;
  ops: number;
  opBudget: number;
  F: Uint8Array;
  B: Uint8Array;
  waysB: Float64Array;
  canPlace: Uint8Array;
  canF: Uint8Array;
  canE: Uint8Array;
  lineBuf: Int8Array;
  forcedBuf: Int8Array;

  constructor(p: Puzzle, opBudget: number) {
    this.W = p.width;
    this.H = p.height;
    this.rowClues = p.rows;
    this.colClues = p.cols;
    this.grid = new Int8Array(this.W * this.H);
    this.rowWays = new Float64Array(this.H).fill(COUNT_CAP);
    this.colWays = new Float64Array(this.W).fill(COUNT_CAP);
    this.ops = 0;
    this.opBudget = opBudget;
    const maxN = Math.max(this.W, this.H);
    let maxK = 0;
    for (const c of [...p.rows, ...p.cols]) maxK = Math.max(maxK, c.length);
    const states = (maxK + 1) * (maxN + 1);
    this.F = new Uint8Array(states);
    this.B = new Uint8Array(states);
    this.waysB = new Float64Array(states);
    this.canPlace = new Uint8Array(Math.max(1, maxK) * (maxN + 1));
    this.canF = new Uint8Array(maxN);
    this.canE = new Uint8Array(maxN);
    this.lineBuf = new Int8Array(maxN);
    this.forcedBuf = new Int8Array(maxN);
  }

  // Exact line solve: writes forced cells into forcedBuf[0..n).
  // Returns placement count (capped), or -1 on contradiction.
  solveLine(cells: Int8Array, n: number, clue: number[]): number {
    const k = clue.length;
    const W1 = n + 1;
    const { F, B, waysB, canPlace, canF, canE, forcedBuf } = this;
    forcedBuf.fill(0, 0, n);
    F.fill(0);
    B.fill(0);
    waysB.fill(0);
    canPlace.fill(0);
    canF.fill(0, 0, n);
    canE.fill(0, 0, n);
    const idx = (r: number, pp: number) => r * W1 + pp;
    for (let r = 0; r < k; r++) {
      const len = clue[r]!;
      for (let pp = 0; pp + len <= n; pp++) {
        let ok = 1;
        for (let i = pp; i < pp + len; i++) if (cells[i] === 2) { ok = 0; break; }
        if (ok && pp + len < n && cells[pp + len] === 1) ok = 0;
        canPlace[r * W1 + pp] = ok;
      }
    }
    F[idx(0, 0)] = 1;
    for (let r = 0; r <= k; r++) {
      for (let pp = 0; pp <= n; pp++) {
        if (!F[idx(r, pp)]) continue;
        if (pp < n && cells[pp] !== 1) F[idx(r, pp + 1)] = 1;
        if (r < k && canPlace[r * W1 + pp]) {
          const end = pp + clue[r]!;
          F[idx(r + 1, end < n ? end + 1 : n)] = 1;
        }
      }
    }
    B[idx(k, n)] = 1;
    waysB[idx(k, n)] = 1;
    for (let pp = n - 1; pp >= 0; pp--) {
      B[idx(k, pp)] = cells[pp] !== 1 && B[idx(k, pp + 1)] ? 1 : 0;
      waysB[idx(k, pp)] = cells[pp] !== 1 ? waysB[idx(k, pp + 1)] : 0;
    }
    for (let r = k - 1; r >= 0; r--) {
      for (let pp = n; pp >= 0; pp--) {
        let ok = 0;
        let w = 0;
        if (pp < n && cells[pp] !== 1) {
          w += waysB[idx(r, pp + 1)];
          if (B[idx(r, pp + 1)]) ok = 1;
        }
        if (canPlace[r * W1 + pp]) {
          const end = pp + clue[r]!;
          const np = end < n ? end + 1 : n;
          w += waysB[idx(r + 1, np)];
          if (B[idx(r + 1, np)]) ok = 1;
        }
        B[idx(r, pp)] = ok;
        waysB[idx(r, pp)] = Math.min(COUNT_CAP, w);
      }
    }
    if (!B[idx(0, 0)]) return -1;
    for (let r = 0; r <= k; r++) {
      for (let pp = 0; pp <= n; pp++) {
        if (!F[idx(r, pp)] || !B[idx(r, pp)]) continue;
        if (pp < n && cells[pp] !== 1 && B[idx(r, pp + 1)]) canE[pp] = 1;
        if (r < k && canPlace[r * W1 + pp]) {
          const end = pp + clue[r]!;
          const np = end < n ? end + 1 : n;
          if (B[idx(r + 1, np)]) {
            for (let i = pp; i < end; i++) canF[i] = 1;
            if (end < n) canE[end] = 1;
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      if (canF[i] && !canE[i]) forcedBuf[i] = 1;
      else if (canE[i] && !canF[i]) forcedBuf[i] = 2;
    }
    return waysB[idx(0, 0)];
  }

  getLine(isRow: boolean, li: number): number {
    const { W, H, grid, lineBuf } = this;
    const len = isRow ? W : H;
    for (let i = 0; i < len; i++) lineBuf[i] = isRow ? grid[li * W + i]! : grid[i * W + li]!;
    return len;
  }

  propagate(queue: number[], inQueue: Uint8Array, trail: number[]): boolean {
    const { W, H } = this;
    let qi = 0;
    while (qi < queue.length) {
      const lineId = queue[qi++]!;
      inQueue[lineId] = 0;
      this.ops++;
      const isRow = lineId < H;
      const li = isRow ? lineId : lineId - H;
      const len = this.getLine(isRow, li);
      const clue = isRow ? this.rowClues[li]! : this.colClues[li]!;
      const ways = this.solveLine(this.lineBuf, len, clue);
      if (ways < 0) return false;
      if (isRow) this.rowWays[li] = ways; else this.colWays[li] = ways;
      for (let i = 0; i < len; i++) {
        const f = this.forcedBuf[i]!;
        if (f === 0) continue;
        const cellIdx = isRow ? li * W + i : i * W + li;
        if (this.grid[cellIdx] === 0) {
          this.grid[cellIdx] = f;
          trail.push(cellIdx);
          const cross = isRow ? H + i : i;
          if (!inQueue[cross]) { inQueue[cross] = 1; queue.push(cross); }
        } else if (this.grid[cellIdx] !== f) {
          return false;
        }
      }
    }
    return true;
  }

  undo(trail: number[], mark: number): void {
    for (let i = trail.length - 1; i >= mark; i--) this.grid[trail[i]!] = 0;
    trail.length = mark;
  }

  unknownCount(): number {
    let c = 0;
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === 0) c++;
    return c;
  }

  probeCell(cell: number, val: number, trail: number[]): boolean {
    const r = Math.floor(cell / this.W);
    const c = cell % this.W;
    this.grid[cell] = val;
    trail.push(cell);
    const queue: number[] = [r, this.H + c];
    const inQueue = new Uint8Array(this.H + this.W);
    inQueue[r] = 1;
    inQueue[this.H + c] = 1;
    return this.propagate(queue, inQueue, trail);
  }

  // Probing: for unknown cells in low-placement lines, test both values with
  // propagation. A contradiction forces the other value; otherwise cells forced
  // in both trials are forced. Repeats until no progress or budget spent.
  probingPhase(trail: number[], probeBudget: number): boolean {
    const { W, H } = this;
    const startOps = this.ops;
    let progress = true;
    while (progress && this.ops - startOps < probeBudget) {
      progress = false;
      const lineIds: number[] = [];
      for (let r = 0; r < H; r++) lineIds.push(r);
      for (let c = 0; c < W; c++) lineIds.push(H + c);
      lineIds.sort((a, b) => (a < H ? this.rowWays[a]! : this.colWays[a - H]!) - (b < H ? this.rowWays[b]! : this.colWays[b - H]!));
      for (const lineId of lineIds) {
        if (this.ops - startOps >= probeBudget) break;
        const isRow = lineId < H;
        const li = isRow ? lineId : lineId - H;
        const len = isRow ? W : H;
        const cells: number[] = [];
        for (let i = 0; i < len; i++) {
          const cellIdx = isRow ? li * W + i : i * W + li;
          if (this.grid[cellIdx] === 0) cells.push(cellIdx);
        }
        if (cells.length === 0) continue;
        for (const cell of cells) {
          if (this.grid[cell] !== 0) continue;
          if (this.ops - startOps >= probeBudget) break;
          let mark = trail.length;
          const okF = this.probeCell(cell, 1, trail);
          const forcedF = new Map<number, number>();
          if (okF) for (let i = mark; i < trail.length; i++) forcedF.set(trail[i]!, this.grid[trail[i]!]!);
          this.undo(trail, mark);
          mark = trail.length;
          const okE = this.probeCell(cell, 2, trail);
          const forcedE = new Map<number, number>();
          if (okE) for (let i = mark; i < trail.length; i++) forcedE.set(trail[i]!, this.grid[trail[i]!]!);
          this.undo(trail, mark);
          if (!okF && !okE) return false;
          const toSet: [number, number][] = [];
          if (!okF) toSet.push([cell, 2]);
          else if (!okE) toSet.push([cell, 1]);
          else for (const [idx, v] of forcedF) if (forcedE.get(idx) === v) toSet.push([idx, v]);
          if (toSet.length > 0) {
            progress = true;
            const queue: number[] = [];
            const inQueue = new Uint8Array(H + W);
            for (const [idx, v] of toSet) {
              if (this.grid[idx] === 0) {
                this.grid[idx] = v;
                trail.push(idx);
                const r = Math.floor(idx / W);
                const c = idx % W;
                if (!inQueue[r]) { inQueue[r] = 1; queue.push(r); }
                if (!inQueue[H + c]) { inQueue[H + c] = 1; queue.push(H + c); }
              }
            }
            if (!this.propagate(queue, inQueue, trail)) return false;
          }
        }
      }
    }
    return true;
  }

  // First unknown cell of the line with fewest placements; -1 if solved.
  pickBranch(): number {
    const { W, H } = this;
    let bestWays = Infinity;
    let bestCell = -1;
    for (let r = 0; r < H; r++) {
      const w = this.rowWays[r]!;
      if (w >= bestWays) continue;
      for (let c = 0; c < W; c++) if (this.grid[r * W + c] === 0) { bestWays = w; bestCell = r * W + c; break; }
    }
    for (let c = 0; c < W; c++) {
      const w = this.colWays[c]!;
      if (w >= bestWays) continue;
      for (let r = 0; r < H; r++) if (this.grid[r * W + c] === 0) { bestWays = w; bestCell = r * W + c; break; }
    }
    return bestCell;
  }

  dfs(trail: number[]): boolean {
    if (this.ops > this.opBudget) return false;
    const cell = this.pickBranch();
    if (cell < 0) return true;
    const r = Math.floor(cell / this.W);
    const c = cell % this.W;
    for (const val of [1, 2]) {
      const mark = trail.length;
      this.grid[cell] = val;
      trail.push(cell);
      const queue: number[] = [r, this.H + c];
      const inQueue = new Uint8Array(this.H + this.W);
      inQueue[r] = 1;
      inQueue[this.H + c] = 1;
      if (this.propagate(queue, inQueue, trail) && this.dfs(trail)) return true;
      this.undo(trail, mark);
      if (this.ops > this.opBudget) return false;
    }
    return false;
  }

  solve(): { grid: Int8Array; solved: boolean } {
    const { W, H } = this;
    const trail: number[] = [];
    const queue: number[] = [];
    const inQueue = new Uint8Array(H + W).fill(1);
    for (let i = 0; i < H + W; i++) queue.push(i);
    if (!this.propagate(queue, inQueue, trail)) return { grid: this.grid, solved: false };
    if (this.unknownCount() === 0) return { grid: this.grid, solved: true };
    const probeBudget = Math.floor(this.opBudget * 0.55);
    if (!this.probingPhase(trail, probeBudget)) return { grid: this.grid, solved: false };
    if (this.unknownCount() === 0) return { grid: this.grid, solved: true };
    const ok = this.dfs(trail);
    return { grid: this.grid, solved: ok && this.unknownCount() === 0 };
  }
}

// Deterministic work budget per instance by area tier, calibrated on the practice set.
function budgetFor(width: number, height: number): number {
  const area = width * height;
  if (area <= 900) return 30000;
  if (area <= 2600) return 170000;
  return 60000;
}

function gridText(p: Puzzle, grid: Int8Array): string {
  const lines: string[] = [];
  for (let r = 0; r < p.height; r++) {
    let s = '';
    for (let c = 0; c < p.width; c++) s += grid[r * p.width + c] === 1 ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

for (const id of readdirSync(INPUT_DIR).sort()) {
  let puzzle: Puzzle | null = null;
  try {
    puzzle = readPuzzle(readFileSync(join(INPUT_DIR, id, 'puzzle.txt'), 'utf8'));
    const solver = new Solver(puzzle, budgetFor(puzzle.width, puzzle.height));
    const { grid } = solver.solve();
    mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
    writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), gridText(puzzle, grid));
  } catch {
    if (puzzle) {
      try {
        mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
        writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), gridText(puzzle, new Int8Array(puzzle.width * puzzle.height)));
      } catch { /* nothing more we can do */ }
    }
  }
}
