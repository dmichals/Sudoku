// Pure hint-finding logic. Grids are flat arrays of 81 numbers (0 = empty),
// indexed row * 9 + column. findHint returns a structured result; main.js
// turns it into a message for the player.

import { arePeers, isValidPlacement } from './puzzle.js';

const CELL_COUNT = 81;
const rowOf = (index) => Math.floor(index / 9);
const colOf = (index) => index % 9;

/** Candidates for every empty cell: Map of index -> array of possible values. */
export function candidatesFor(board) {
  const candidates = new Map();
  for (let index = 0; index < CELL_COUNT; index++) {
    if (board[index]) continue;
    const values = [];
    for (let value = 1; value <= 9; value++) {
      if (isValidPlacement(board, index, value)) values.push(value);
    }
    candidates.set(index, values);
  }
  return candidates;
}

/** All 27 units (boxes, rows, columns) with a plain-English name. */
function allUnits() {
  // Boxes first: a hidden single in a 3x3 box is usually easier to spot
  // than one in a row or column, so hints prefer it.
  const units = [];
  for (let boxRow = 0; boxRow < 3; boxRow++) {
    for (let boxCol = 0; boxCol < 3; boxCol++) {
      const cells = [];
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 3; x++) cells.push((boxRow * 3 + y) * 9 + boxCol * 3 + x);
      }
      units.push({ kind: 'box', number: boxRow * 3 + boxCol + 1, cells });
    }
  }
  for (let row = 0; row < 9; row++) {
    units.push({ kind: 'row', number: row + 1, cells: [...Array(9)].map((_, k) => row * 9 + k) });
  }
  for (let col = 0; col < 9; col++) {
    units.push({ kind: 'column', number: col + 1, cells: [...Array(9)].map((_, k) => k * 9 + col) });
  }
  return units;
}

/**
 * XY-wing: a pivot cell with candidates {X, Y}, one wing {X, Z} and another
 * wing {Y, Z}, both wings seeing the pivot. Whichever value the pivot takes,
 * one wing is forced to Z — so any cell that sees both wings cannot be Z.
 * Returns the first elimination found, or null.
 */
function findXyWing(candidates) {
  const bivalue = [...candidates].filter(([, values]) => values.length === 2);

  for (const [pivot, pivotValues] of bivalue) {
    const wings = bivalue.filter(([index, values]) =>
      index !== pivot &&
      arePeers(pivot, index) &&
      values.filter((v) => pivotValues.includes(v)).length === 1);

    for (const [wingA, valuesA] of wings) {
      for (const [wingB, valuesB] of wings) {
        if (wingB <= wingA) continue;
        const zA = valuesA.find((v) => !pivotValues.includes(v));
        const zB = valuesB.find((v) => !pivotValues.includes(v));
        if (zA === undefined || zA !== zB) continue;

        for (const [victim, victimValues] of candidates) {
          if (victim === pivot || victim === wingA || victim === wingB) continue;
          if (!victimValues.includes(zA)) continue;
          if (!arePeers(wingA, victim) || !arePeers(wingB, victim)) continue;

          const remaining = victimValues.filter((v) => v !== zA);
          return {
            type: 'xy-wing',
            pivot, pivotValues,
            wings: [
              { index: wingA, values: valuesA },
              { index: wingB, values: valuesB },
            ],
            eliminate: zA,
            index: victim,
            // If the elimination leaves one candidate, the cell is decided.
            value: remaining.length === 1 ? remaining[0] : null,
            remaining,
          };
        }
      }
    }
  }
  return null;
}

/**
 * Finds the next hint for `board` given its `solution`.
 * `givens` (optional boolean array) marks puzzle cells, which are never
 * reported as wrong entries.
 *
 * Result types: 'wrong' | 'naked-single' | 'hidden-single' | 'xy-wing' |
 * 'reveal' | 'solved'. Each carries `index`, the cell to select.
 */
export function findHint(board, solution, givens) {
  // 1. A wrong entry makes every other deduction suspect — flag it first,
  //    without revealing the correct value.
  for (let index = 0; index < CELL_COUNT; index++) {
    if (board[index] && board[index] !== solution[index] && !(givens && givens[index])) {
      return { type: 'wrong', index };
    }
  }

  const candidates = candidatesFor(board);
  if (candidates.size === 0) return { type: 'solved', index: -1 };

  // 2. Naked single: a cell with only one candidate left.
  for (const [index, values] of candidates) {
    if (values.length === 1) return { type: 'naked-single', index, value: values[0] };
  }

  // 3. Hidden single: a value that fits in only one cell of a unit.
  for (const unit of allUnits()) {
    for (let value = 1; value <= 9; value++) {
      const spots = unit.cells.filter(
        (index) => candidates.has(index) && candidates.get(index).includes(value));
      if (spots.length === 1) {
        return { type: 'hidden-single', index: spots[0], value, unit: { kind: unit.kind, number: unit.number } };
      }
    }
  }

  // 4. XY-wing elimination.
  const xyWing = findXyWing(candidates);
  if (xyWing) return xyWing;

  // 5. Fallback: reveal the most constrained empty cell.
  let bestIndex = -1;
  let bestCount = Infinity;
  for (const [index, values] of candidates) {
    if (values.length < bestCount) {
      bestCount = values.length;
      bestIndex = index;
    }
  }
  return { type: 'reveal', index: bestIndex, value: solution[bestIndex] };
}

export { rowOf, colOf };
