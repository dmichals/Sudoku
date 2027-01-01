# Sudoku Challenge

Play at https://dmichals.github.io/Sudoku/

Sudoku with shareable **game codes**: a code like `M4821` (difficulty letter
E/M/H + a seed number) always generates the same puzzle, so friends can play
the identical grid and compare times. Pencil notes, auto-pencil, fill-singles,
undo, keyboard and touch input, dark mode, installable/offline (PWA).

**Scoring:** score = time in seconds + moves × 2 + assists × 60 (Auto pencil, Fill singles, and Hint each count as an assist). Lower is better.
**Personal bests** are saved on your own device (localStorage), best score per
game code. There is no cloud leaderboard on GitHub Pages — share your result
with the Share button instead. (The shared leaderboard in `app/src/leaderboard.js`
only activates inside a Claude artifact, where `window.claude` exists.)

## Repo layout

- Root = the built site served by GitHub Pages from the branch
  (`index.html`, `assets/`, `manifest.json`, `sw.js`, icons).
- `app/` = the readable Vite source project.

## Develop / rebuild

```bash
cd app
npm install
npm run dev      # local dev server
npm run build    # builds into the repo root (../), ready to commit
```

After building, commit the changed root files (`index.html`, `assets/`,
`manifest.json`, `sw.js`) along with any `app/` source changes and push —
Pages redeploys from the branch automatically. Bump the cache name in
`app/public/sw.js` when you want installed copies to refresh promptly.

All rights reserved unless the owner adds a license.
