import './styles.css';
import {
  CLUES_BY_DIFFICULTY,
  DIFFICULTY_BY_CLUES,
  arePeers,
  createRandom,
  generatePuzzle,
  isValidPlacement,
} from './puzzle.js';
import { connectBackend } from './leaderboard.js';
import { findHint } from './hint.js';

const CELL_COUNT = 81;
const $ = (selector) => document.querySelector(selector);

/** All mutable game state lives here. */
const game = {
  code: '',
  solution: [],
  givens: [], // true for cells that came with the puzzle
  board: [], // current numbers, 0 = empty
  notes: [], // one Set of pencil marks per cell
  selected: -1,
  noteMode: false,
  history: [], // undo snapshots
  seconds: 0,
  moves: 0,
  assists: 0, // Auto pencil / Fill singles / Hint uses
  penalty: 0, // score penalty: Auto pencil 15, Fill singles 30, Hint 60
  won: false,
  timerId: null,
};

let backend = null; // set once connectBackend() resolves; null = solo play
let stopWatching = null;

const boardElement = $('#board');
const padElement = $('#pad');

/* ---------- Small helpers ---------- */

function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

/** Game codes look like "M4821": difficulty letter (E, M, H) + a 1-6 digit seed. */
function parseGameCode(text) {
  const match = /^([EMH])(\d{1,6})$/.exec((text || '').trim().toUpperCase());
  return match ? { difficulty: match[1], seed: Number(match[2]) } : null;
}

function updateStatus() {
  $('#status').textContent = `${formatTime(game.seconds)} · ${game.moves} moves`;
}

function hasConflict(index) {
  const value = game.board[index];
  if (!value) return false;
  for (let other = 0; other < CELL_COUNT; other++) {
    if (other !== index && game.board[other] === value && arePeers(index, other)) {
      return true;
    }
  }
  return false;
}

function removeNoteFromPeers(index, value) {
  for (let other = 0; other < CELL_COUNT; other++) {
    if (arePeers(index, other)) game.notes[other].delete(value);
  }
}

/* ---------- Building the page ---------- */

function buildBoard() {
  for (let index = 0; index < CELL_COUNT; index++) {
    const row = Math.floor(index / 9);
    const col = index % 9;

    const cell = document.createElement('button');
    cell.className = 'cell';
    if (col % 3 === 2) cell.classList.add('c3');
    if (row % 3 === 2) cell.classList.add('r3');
    if (col === 8) cell.classList.add('c8');
    if (row === 8) cell.classList.add('r8');
    cell.setAttribute('role', 'gridcell');
    cell.addEventListener('click', () => {
      game.selected = index;
      render();
    });
    boardElement.appendChild(cell);
  }
}

function buildNumberPad() {
  for (let value = 1; value <= 9; value++) {
    const button = document.createElement('button');
    button.textContent = value;
    button.dataset.value = value;
    button.addEventListener('click', () => enterValue(value));
    padElement.appendChild(button);
  }
}

/* ---------- Rendering ---------- */

function notesMarkup(noteSet, highlightValue) {
  const spans = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    .map(
      (n) =>
        `<span${n === highlightValue && noteSet.has(n) ? ' class="note-hi"' : ''}>${noteSet.has(n) ? n : ''}</span>`,
    )
    .join('');
  return `<div class="notes">${spans}</div>`;
}

function render() {
  const selectedValue = game.selected >= 0 ? game.board[game.selected] : 0;

  [...boardElement.children].forEach((cell, index) => {
    const value = game.board[index];
    const isSelected = index === game.selected;
    const sharesValue =
      !isSelected &&
      selectedValue !== 0 &&
      (value === selectedValue || game.notes[index].has(selectedValue));
    const isPeer =
      !isSelected && !sharesValue && game.selected >= 0 && arePeers(game.selected, index);

    cell.classList.toggle('given', game.givens[index]);
    cell.classList.toggle('mine', !game.givens[index] && value !== 0);
    cell.classList.toggle('sel', isSelected);
    cell.classList.toggle('same', sharesValue);
    cell.classList.toggle('peer', isPeer);
    cell.classList.toggle('err', !game.givens[index] && hasConflict(index));

    cell.setAttribute(
      'aria-label',
      `Row ${Math.floor(index / 9) + 1} column ${(index % 9) + 1}, ${value || 'empty'}`,
    );

    if (value) {
      cell.textContent = value;
    } else if (game.notes[index].size) {
      cell.innerHTML = notesMarkup(game.notes[index], selectedValue);
    } else {
      cell.textContent = '';
    }
  });

  // Dim a number pad button once all nine of that number are placed.
  for (const button of padElement.children) {
    const placed = game.board.filter((v) => v === Number(button.dataset.value)).length;
    button.classList.toggle('done', placed >= 9);
  }

  checkForWin();
}

/* ---------- Actions ---------- */

function saveSnapshot() {
  game.history.push({
    board: game.board.slice(),
    notes: game.notes.map((noteSet) => [...noteSet]),
  });
}

function undo() {
  if (!game.history.length || game.won) return;
  const snapshot = game.history.pop();
  game.board = snapshot.board;
  game.notes = snapshot.notes.map((values) => new Set(values));
  render();
}

/** Places, clears or (in note mode) pencils a number in the selected cell. Value 0 erases. */
function enterValue(value) {
  const index = game.selected;
  if (index < 0 || game.givens[index] || game.won) return;

  saveSnapshot();
  const previousValue = game.board[index];

  if (value && game.noteMode && !game.board[index]) {
    const notes = game.notes[index];
    if (notes.has(value)) notes.delete(value);
    else notes.add(value);
  } else if (value) {
    // Pressing the same number again clears the cell.
    game.board[index] = game.board[index] === value ? 0 : value;
    game.notes[index].clear();
    if (game.board[index]) removeNoteFromPeers(index, value);
  } else {
    game.board[index] = 0;
    game.notes[index].clear();
  }

  if (game.board[index] !== previousValue) {
    game.moves++;
    updateStatus();
  }
  render();
}

/** Auto pencil: replace all notes with every number that is still possible in each empty cell. */
function fillAllNotes() {
  if (game.won) return;
  saveSnapshot();
  game.assists++;
  game.penalty += 15;

  for (let index = 0; index < CELL_COUNT; index++) {
    game.notes[index] = new Set();
    if (game.board[index]) continue;
    for (let value = 1; value <= 9; value++) {
      if (isValidPlacement(game.board, index, value)) game.notes[index].add(value);
    }
  }
  render();
}

/** Fill singles: place the number in every cell with exactly one pencil mark, repeating until none are left. */
function fillSingleNotes() {
  if (game.won) return;
  saveSnapshot();

  let totalFilled = 0;
  let filledThisPass;
  do {
    filledThisPass = 0;
    for (let index = 0; index < CELL_COUNT; index++) {
      if (!game.board[index] && game.notes[index].size === 1) {
        const [value] = game.notes[index];
        game.board[index] = value;
        game.notes[index].clear();
        removeNoteFromPeers(index, value);
        filledThisPass++;
      }
    }
    totalFilled += filledThisPass;
  } while (filledThisPass > 0);

  if (totalFilled === 0) {
    game.history.pop(); // nothing changed, so don't leave an empty undo step
  } else {
    game.moves += totalFilled;
    game.assists++;
    game.penalty += 30;
    updateStatus();
  }
  render();
}

/* ---------- Hint ---------- */

const cellName = (index) => `row ${Math.floor(index / 9) + 1} column ${(index % 9) + 1}`;

/**
 * Points at the next logical step without filling anything in.
 * Counts as an assist, like Auto pencil.
 */
function showHint() {
  if (game.won) return;
  game.assists++;
  game.penalty += 60;

  const hint = findHint(game.board, game.solution, game.givens);
  let text;
  switch (hint.type) {
    case 'wrong':
      text = `Hint: ${cellName(hint.index)} doesn't fit — check it.`;
      break;
    case 'naked-single':
      text = `Hint: ${cellName(hint.index)} can only be ${hint.value}.`;
      break;
    case 'hidden-single': {
      const where = hint.unit.kind === 'box'
        ? `In the ${['top-left', 'top-middle', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-middle', 'bottom-right'][hint.unit.number - 1]} box`
        : `In ${hint.unit.kind} ${hint.unit.number}`;
      text = `Hint: ${where}, ${hint.value} can only go in ${cellName(hint.index)}.`;
      break;
    }
    case 'xy-wing': {
      const [wingA, wingB] = hint.wings;
      text =
        `Hint: ${cellName(hint.pivot)} is ${hint.pivotValues.join(' or ')}. ` +
        `${cellName(wingA.index)} is ${wingA.values.join(' or ')} and ` +
        `${cellName(wingB.index)} is ${wingB.values.join(' or ')}, so one of them must be ${hint.eliminate}. ` +
        `Both can see ${cellName(hint.index)}, so it can't be ${hint.eliminate}` +
        (hint.value ? ` — it must be ${hint.value}.` : '.');
      break;
    }
    case 'reveal':
      text = `No simple logical step found — ${cellName(hint.index)} is ${hint.value}.`;
      break;
    default:
      text = 'Nothing left to hint — the board is complete.';
  }

  if (hint.index >= 0) game.selected = hint.index;
  $('#message').textContent = text;
  render();
}

/* ---------- Local bests (personal, on this device) ---------- */

const BESTS_KEY = 'sudoku_bests_v1';

function loadBests() {
  try { return JSON.parse(localStorage.getItem(BESTS_KEY)) || {}; } catch { return {}; }
}

/** Saves a win if it beats the stored best for the code. Returns {best, isNewBest}. */
function saveLocalBest(code, seconds, moves, assists, penalty) {
  const score = seconds + moves * 2 + penalty;
  const bests = loadBests();
  const prev = bests[code];
  const isNewBest = !prev || score < prev.score;
  if (isNewBest) {
    bests[code] = { code, secs: seconds, moves, assists, penalty, score, at: Date.now() };
    try { localStorage.setItem(BESTS_KEY, JSON.stringify(bests)); } catch {}
  }
  return { best: bests[code], isNewBest };
}

function shareText() {
  return `Sudoku ${game.code} solved in ${formatTime(game.seconds)} with ${game.moves} moves! \u{1F9E9} Can you beat my time? https://dmichals.github.io/Sudoku/`;
}

async function shareResult() {
  const text = shareText();
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    throw new Error('no web share');
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    try {
      await navigator.clipboard.writeText(text);
      $('#message').textContent = 'Result copied — paste it anywhere to share.';
    } catch {
      $('#message').textContent = text;
    }
  }
}

/* ---------- Game lifecycle ---------- */

function startGame(codeText) {
  let parsed = parseGameCode(codeText);
  if (!parsed) {
    parsed = {
      difficulty: DIFFICULTY_BY_CLUES[Number($('#difficulty').value)] || 'M',
      seed: 1000 + Math.floor(Math.random() * 9000),
    };
  }

  const clues = CLUES_BY_DIFFICULTY[parsed.difficulty];
  game.code = `${parsed.difficulty}${parsed.seed}`;
  $('#difficulty').value = clues;
  $('#code').value = game.code;

  // Same code -> same seed -> same puzzle for every player.
  const random = createRandom(parsed.seed * 7919 + 1);
  const { solution, puzzle } = generatePuzzle(clues, random);

  game.solution = solution;
  game.board = puzzle.slice();
  game.givens = puzzle.map((value) => value > 0);
  game.notes = Array.from({ length: CELL_COUNT }, () => new Set());
  game.selected = -1;
  game.history = [];
  game.won = false;
  game.seconds = 0;
  game.moves = 0;
  game.assists = 0;
  game.penalty = 0;

  $('#message').textContent = '';
  $('#share-bar').hidden = true;
  updateStatus();

  clearInterval(game.timerId);
  game.timerId = setInterval(() => {
    game.seconds++;
    updateStatus();
  }, 1000);

  render();
  watchLeaderboard();
}

function checkForWin() {
  if (game.won) return;
  if (!game.board.every((value, index) => value === game.solution[index])) return;

  game.won = true;
  clearInterval(game.timerId);
  const score = game.seconds + game.moves * 2 + game.penalty;
  const { best, isNewBest } = saveLocalBest(game.code, game.seconds, game.moves, game.assists, game.penalty);
  $('#message').textContent =
    `Solved in ${formatTime(game.seconds)} with ${game.moves} moves (score ${score}). ` +
    (isNewBest ? 'New personal best for this code!' :
      `Your best for ${game.code}: ${formatTime(best.secs)} · ${best.moves} moves (score ${best.score}).`);
  $('#share-bar').hidden = false;

  if (backend) {
    backend
      .saveResult(game.code, {
        seconds: game.seconds,
        moves: game.moves,
        assists: game.assists,
      })
      .catch(() => {
        $('#message').textContent += " (Couldn't save your result.)";
      });
  }
}

/* ---------- Leaderboard ---------- */

function watchLeaderboard() {
  if (stopWatching) {
    stopWatching();
    stopWatching = null;
  }

  const section = $('#leaderboard');
  if (!backend) {
    section.hidden = true;
    return;
  }

  section.hidden = false;
  $('#leaderboard-code').textContent = game.code;

  const watchedCode = game.code;
  stopWatching = backend.watchResults(
    watchedCode,
    async (rows) => {
      if (watchedCode !== game.code) return;
      rows.sort((a, b) => a.secs - b.secs || a.moves - b.moves);
      const profiles = await backend.resolveProfiles(rows.map((row) => row.uid));
      if (watchedCode !== game.code) return;
      renderLeaderboard(rows, profiles);
    },
    () => {
      section.hidden = true;
    },
  );
}

function renderLeaderboard(rows, profiles) {
  const list = $('#leaderboard-list');
  list.textContent = '';
  $('#leaderboard-empty').hidden = rows.length > 0;

  for (const row of rows) {
    const profile = profiles[row.uid] || {};
    const isMe = Boolean(profile.isMe) || row.uid === backend.userId;

    const item = document.createElement('li');
    if (isMe) item.className = 'me';
    item.append(isMe ? 'You' : profile.name || 'Someone');

    const details = document.createElement('span');
    details.className = 'status';
    const assistText = row.assists
      ? ` · ${row.assists} assist${row.assists > 1 ? 's' : ''}`
      : '';
    details.textContent = ` — ${formatTime(row.secs)} · ${row.moves} moves${assistText}`;

    item.append(details);
    list.append(item);
  }
}

/* ---------- Event wiring ---------- */

$('#new-game').addEventListener('click', () => startGame());
$('#difficulty').addEventListener('change', () => startGame());
$('#undo').addEventListener('click', undo);
$('#erase').addEventListener('click', () => enterValue(0));
$('#auto-pencil').addEventListener('click', fillAllNotes);
$('#fill-singles').addEventListener('click', fillSingleNotes);
$('#hint').addEventListener('click', showHint);

$('#load-code').addEventListener('click', () => {
  if (!parseGameCode($('#code').value)) {
    $('#message').textContent = 'Codes look like M4821 (E, M or H plus a number).';
    return;
  }
  startGame($('#code').value);
});

$('#note-mode').addEventListener('click', (event) => {
  game.noteMode = !game.noteMode;
  event.currentTarget.setAttribute('aria-pressed', String(game.noteMode));
});

document.addEventListener('keydown', (event) => {
  // Don't steal keystrokes while typing a game code or using the difficulty menu.
  if (event.target.matches('input, select')) return;

  if (/^[1-9]$/.test(event.key)) {
    enterValue(Number(event.key));
    event.preventDefault();
  } else if (['Backspace', 'Delete', '0'].includes(event.key)) {
    enterValue(0);
    event.preventDefault();
  } else if (event.key.toLowerCase() === 'n') {
    $('#note-mode').click();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    undo();
    event.preventDefault();
  } else if (event.key.startsWith('Arrow')) {
    const step = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const current = game.selected < 0 ? 40 : game.selected;
    const next = current + step;
    const hitsLeftEdge = step === -1 && current % 9 === 0;
    const hitsRightEdge = step === 1 && current % 9 === 8;

    if (next >= 0 && next < CELL_COUNT && !hitsLeftEdge && !hitsRightEdge) {
      game.selected = next;
      render();
      boardElement.children[next].focus();
    }
    event.preventDefault();
  }
});

/* ---------- Start ---------- */

buildBoard();
buildNumberPad();
startGame();

// Connect the shared leaderboard in the background; the game is playable without it.
connectBackend().then((connected) => {
  backend = connected;
  watchLeaderboard();
});

$('#share').addEventListener('click', shareResult);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
