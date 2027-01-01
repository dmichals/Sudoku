// Shared leaderboard backend.
//
// This uses the `window.claude` runtime, which only exists when the page is
// opened as a Claude artifact. Anywhere else (local dev, GitHub Pages) the
// connection returns null and the app runs as a solo game with no leaderboard.
//
// To add a leaderboard outside Claude, replace this file with an implementation
// of the same four members (userId, saveResult, watchResults, resolveProfiles)
// backed by something like Firebase or Supabase. main.js doesn't need to change.

const RESULTS_COLLECTION = 'results';

export async function connectBackend() {
  try {
    if (typeof window.claude === 'undefined') return null;

    const db = await window.claude.use('db');
    if (!db) return null;

    const user = await window.claude.use('user');
    const userId = user ? await user.id() : null;

    return {
      userId,

      /** Saves a result, keeping only the player's best (fastest, then fewest moves) per game code. */
      async saveResult(code, { seconds, moves, assists }) {
        if (!userId) return;

        const ref = db.doc(`${RESULTS_COLLECTION}/${code}_${userId}`);
        const existing = await ref.get();
        if (existing.exists) {
          const previous = existing.data();
          const previousIsBetter =
            previous.secs < seconds ||
            (previous.secs === seconds && previous.moves <= moves);
          if (previousIsBetter) return;
        }

        await ref.set({
          code,
          uid: userId,
          secs: seconds,
          moves,
          assists,
          at: Date.now(),
        });
      },

      /** Live-updates `onRows` with every result for a game code. Returns an unsubscribe function. */
      watchResults(code, onRows, onError) {
        return db
          .collection(RESULTS_COLLECTION)
          .where('code', '==', code)
          .onSnapshot(
            (snapshot) => onRows(snapshot.docs.map((doc) => doc.data())),
            onError,
          );
      },

      /** Maps user ids to { name, isMe, ... }. Never throws. */
      async resolveProfiles(userIds) {
        try {
          return user ? await user.profiles(userIds) : {};
        } catch {
          return {};
        }
      },
    };
  } catch {
    return null;
  }
}
