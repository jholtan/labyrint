import { Game, type GameState } from "./game";

const SAVE_KEY = "labyrint.save";
/** Must be increased when saved games from older versions can no longer be loaded. */
const SAVE_VERSION = 1;

interface SavedGame {
  version: number;
  /** Playing time in milliseconds. */
  elapsed: number;
  game: GameState;
}

/** Overwrites the saved game, or removes it if the game is over. Returns false if the browser refused. */
export function saveGame(game: Game, elapsed: number): boolean {
  try {
    if (game.isOver) {
      localStorage.removeItem(SAVE_KEY);
    } else {
      const saved: SavedGame = { version: SAVE_VERSION, elapsed, game: game.getState() };
      localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
    }
    return true;
  } catch {
    return false;
  }
}

/** Returns nothing if there is no saved game, or if it is damaged or from an incompatible version. */
export function loadGame(): { game: Game; elapsed: number } | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as SavedGame | null;
    if (saved?.version !== SAVE_VERSION) return undefined;
    return { game: Game.fromState(saved.game), elapsed: saved.elapsed };
  } catch {
    return undefined;
  }
}
