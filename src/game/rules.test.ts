import { describe, expect, it } from 'vitest';
import { PUCK, TABLES, THREE_LINE, TWO_LINE, WAX } from '../physics/spec';
import { createPuck, lay, type Owner, type Puck } from '../physics/world';
import { shake, SKILL, think, tryShot, type Level } from './ai';
import { nextStarter, scoreFrame, valueOf } from './rules';

const table = TABLES[3]!;
const end = -table.length / 2;
let id = 0;
/** Puck vars bakkant ligger `rear` meter från poängänden. */
const at = (owner: Owner, rear: number, x = 0): Puck => {
  const puck = createPuck(id++, owner);
  lay(puck, x, end + rear - PUCK.radius);
  return puck;
};

describe('poäng', () => {
  it('räknar bara zoner som är helt passerade', () => {
    expect(valueOf(at('kim', THREE_LINE - 0.001), table)).toBe(3);
    expect(valueOf(at('kim', THREE_LINE + 0.001), table)).toBe(2);
    expect(valueOf(at('kim', TWO_LINE + 0.001), table)).toBe(1);
    expect(valueOf(at('kim', table.foul + 0.001), table)).toBe(0);
    expect(valueOf(at('kim', PUCK.radius * 1.9), table)).toBe(4);
  });

  it('bara den längst fram får poäng, för puckar före motståndarens bästa', () => {
    const { winner, points, counting } = scoreFrame([at('player', 0.1), at('player', 0.25, 0.1), at('kim', 0.28, -0.1), at('player', 0.5)], table);
    expect([winner, points, counting.length]).toEqual(['player', 5, 2]);
  });

  it('vinnaren börjar nästa omgång, och noll poäng byter sista skottet', () => {
    expect(nextStarter({ winner: 'kim', points: 2, counting: [] }, 'player')).toBe('kim');
    expect(nextStarter({ winner: null, points: 0, counting: [] }, 'player')).toBe('kim');
  });
});

/** Fast slumpföljd så att testerna alltid ger samma svar. */
const seeded = (seed: number) => (): number => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe('Kim', () => {
  const situation = (pucks: Puck[], left: number) => ({ pucks, table, mu: WAX.normalt, left, startX: -0.12, startZ: table.length / 2 - 0.4 });
  const decide = (pucks: Puck[], left: number, level: Level) => {
    const thinking = think(situation(pucks, left), level, seeded(7));
    for (;;) {
      const { value, done } = thinking.next();
      if (done) return value!;
    }
  };

  it('slår bort spelarens trea med sista skottet', () => {
    const pucks = [at('player', 0.1)];
    expect(tryShot(situation(pucks, 0), decide(pucks, 0, 'svår'))).toBeGreaterThan(0);
  });

  it('spelar bättre på svår än på lätt', () => {
    const mean = (level: Level): number => {
      const random = seeded(3);
      const shot = decide([], 0, level);
      let sum = 0;
      for (let i = 0; i < 60; i++) sum += tryShot(situation([], 0), shake(shot, level, random));
      return sum / 60;
    };
    expect(SKILL['svår'].speed).toBeLessThan(SKILL['lätt'].speed);
    expect(mean('svår')).toBeGreaterThan(mean('lätt'));
  });
});
