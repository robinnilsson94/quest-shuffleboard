import { PUCK, THREE_LINE, TWO_LINE, type TableSpec } from '../physics/spec';
import type { Owner, Puck } from '../physics/world';

export const PUCKS_EACH = 4;

/** Hela pucken måste ha passerat foul-linjen, annars tas den bort. */
export const pastFoul = (puck: Puck, table: TableSpec): boolean =>
  puck.mode === 'board' && puck.z + PUCK.radius < -table.length / 2 + table.foul;

/** Puckens värde om den räknas. En puck på en linje får det lägre värdet; en som hänger över kortsidan ger 4. */
export function valueOf(puck: Puck, table: TableSpec): number {
  if (!pastFoul(puck, table)) return 0;
  const end = -table.length / 2;
  if (puck.z - PUCK.radius < end) return 4;
  const rear = puck.z + PUCK.radius;
  if (rear < end + THREE_LINE) return 3;
  return rear < end + TWO_LINE ? 2 : 1;
}

export interface FrameResult {
  winner: Owner | null;
  points: number;
  counting: Puck[];
}

/** Knock-off: bara den som ligger längst fram får poäng, för varje puck som ligger före motståndarens bästa. */
export function scoreFrame(pucks: readonly Puck[], table: TableSpec): FrameResult {
  const live = pucks.filter((p) => pastFoul(p, table)).sort((a, b) => a.z - b.z);
  const lead = live[0];
  if (!lead) return { winner: null, points: 0, counting: [] };
  const rival = live.findIndex((p) => p.owner !== lead.owner);
  const counting = live.slice(0, rival < 0 ? live.length : rival);
  return { winner: lead.owner, points: counting.reduce((sum, p) => sum + valueOf(p, table), 0), counting };
}

export const other = (owner: Owner): Owner => (owner === 'player' ? 'kim' : 'player');

/** Den som fick poäng börjar nästa omgång. Blev det noll byter sista skottet sida, så den som sköt sist börjar. */
export const nextStarter = (result: FrameResult, starter: Owner): Owner => result.winner ?? other(starter);
