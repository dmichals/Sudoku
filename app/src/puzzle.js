// Pure puzzle logic: seeded randomness, solving, and puzzle generation.
// Grids are flat arrays of 81 numbers (0 = empty), indexed row * 9 + column.

export const CLUES_BY_DIFFICULTY = { E: 40, M: 34, H: 28 };
export const DIFFICULTY_BY_CLUES = { 40: 'E', 34: 'M', 28: 'H' };

const CELL_COUNT = 81;

/** Seeded random number generator (mulberry32). Returns a function giving [0, 1). */
export function createRandom(seed) {
  let state = seed;
  return function random() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle, in place. */
export function shuffle(items, random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** True if `value` does not already appear in the row, column or box of `index`. */
export function isValidPlacement(grid, index, value) {
  const row = Math.floor(index / 9);
  const col = index % 9;

  for (let k = 0; k < 9; k++) {
    if (grid[row * 9 + k] === value || grid[k * 9 + col] === value) return false;
  }

  const boxRow = row - (row % 3);
  const boxCol = col - (col % 3);
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      if (grid[(boxRow + y) * 9 + boxCol + x] === value) return false;
    }
  }
  return true;
}

/** True if two different cells share a row, column or 3x3 box. */
export function arePeers(indexA, indexB) {
  if (indexA === indexB) return false;
  const rowA = Math.floor(indexA / 9);
  const rowB = Math.floor(indexB / 9);
  const colA = indexA % 9;
  const colB = indexB % 9;
  return (
    rowA === rowB ||
    colA === colB ||
    (Math.floor(rowA / 3) === Math.floor(rowB / 3) &&
      Math.floor(colA / 3) === Math.floor(colB / 3))
  );
}

/**
 * Backtracking solver. Fills `grid` in place and returns the number of solutions
 * found, stopping once `limit` is reached. If `random` is given, candidates are
 * tried in shuffled order (used to build a random full grid).
 * Always picks the empty cell with the fewest candidates.
 */
export function solve(grid, limit, random) {
  let solutionCount = 0;

  function search() {
    let bestIndex = -1;
    let bestCandidates = null;

    for (let index = 0; index < CELL_COUNT; index++) {
      if (grid[index]) continue;

      const candidates = [];
      for (let value = 1; value <= 9; value++) {
        if (isValidPlacement(grid, index, value)) candidates.push(value);
      }

      if (!bestCandidates || candidates.length < bestCandidates.length) {
        bestIndex = index;
        bestCandidates = candidates;
        if (candidates.length < 2) break;
      }
    }

    if (bestIndex < 0) {
      solutionCount++;
      return solutionCount >= limit;
    }

    if (random) shuffle(bestCandidates, random);

    for (const value of bestCandidates) {
      grid[bestIndex] = value;
      if (search()) return true;
    }
    grid[bestIndex] = 0;
    return false;
  }

  search();
  return solutionCount;
}

/**
 * Builds a puzzle with a unique solution and `clueCount` given numbers.
 * The same `random` sequence always produces the same puzzle.
 */
export function generatePuzzle(clueCount, random) {
  const solution = Array(CELL_COUNT).fill(0);
  solve(solution, 1, random);

  const puzzle = solution.slice();
  const cellsToRemove = CELL_COUNT - clueCount;
  let removed = 0;

  for (const index of shuffle([...Array(CELL_COUNT).keys()], random)) {
    if (removed >= cellsToRemove) break;

    const savedValue = puzzle[index];
    puzzle[index] = 0;

    // Keep the removal only if the puzzle still has exactly one solution.
    if (solve(puzzle.slice(), 2, null) === 1) {
      removed++;
    } else {
      puzzle[index] = savedValue;
    }
  }

  return { solution, puzzle };
}
