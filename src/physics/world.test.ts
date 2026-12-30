import { describe, expect, it } from 'vitest';
import { BOARD_WIDTH, GRAVITY, GUTTER_DEPTH, PUCK, SURFACE_HEIGHT, TABLES, WAX } from './spec';
import { createPuck, launch, moving, speedFor, step, type Hit, type Puck, type Shot } from './world';

const table = TABLES[3]!;
const mu = WAX.normalt;

const run = (pucks: Puck[], seconds = 20, hits?: Hit[]): number => {
  let t = 0;
  for (; t < seconds && moving(pucks); t += 0.001) step(pucks, table, mu, 0.001, { hits });
  return t;
};
const shoot = (shot: Partial<Shot>, id = 0): Puck => {
  const puck = createPuck(id, 'player');
  launch(puck, { x: 0, z: 0, vx: 0, vz: 0, spin: 0, ...shot });
  return puck;
};

describe('glidning', () => {
  it('stannar efter v²/2µg', () => {
    const v = speedFor(2.5, mu);
    const puck = shoot({ z: 2, vz: -v });
    const t = run([puck]);
    expect(2 - puck.z).toBeCloseTo(2.5, 1);
    expect(t).toBeCloseTo(v / (mu * GRAVITY), 1);
    expect(puck.mode).toBe('board');
  });

  it('snurr gör att pucken glider längre och böjer av åt olika håll', () => {
    const plain = shoot({ z: 2.5, vz: -1.5 });
    const right = shoot({ z: 2.5, vz: -1.5, spin: 40 });
    const left = shoot({ z: 2.5, vz: -1.5, spin: -40 });
    for (const puck of [plain, right, left]) run([puck]);
    expect(right.z).toBeLessThan(plain.z - 0.05);
    expect(right.x).toBeCloseTo(-left.x, 4);
    expect(Math.abs(right.x)).toBeGreaterThan(0.001);
    expect(Math.abs(right.x)).toBeLessThan(0.1);
  });

  it('ligger still på den skålade ytan', () => {
    const puck = shoot({ x: 0.2, vz: -0.01 });
    run([puck]);
    expect(puck.x).toBeCloseTo(0.2, 3);
  });
});

describe('krockar', () => {
  it('rak träff lämnar över nästan all fart', () => {
    const a = shoot({ z: 1, vz: -2 });
    const b = shoot({ z: 1 - 2 * PUCK.radius - 0.001 }, 1);
    for (let i = 0; i < 5; i++) step([a, b], table, mu, 0.001);
    expect(-b.vz).toBeGreaterThan(1.8);
    expect(-a.vz).toBeLessThan(0.2);
  });

  it('bevarar rörelsemängd och ökar inte energin vid sned träff', () => {
    const a = shoot({ z: 1, vz: -2, spin: 10 });
    const b = shoot({ z: 1 - 1.6 * PUCK.radius, x: 1.15 * PUCK.radius }, 1);
    const hits: Hit[] = [];
    for (let i = 0; i < 10; i++) step([a, b], table, 0, 0.001, { hits });
    expect(a.vx + b.vx).toBeCloseTo(0, 3);
    expect(a.vz + b.vz).toBeCloseTo(-2, 3);
    expect(a.vx ** 2 + a.vz ** 2 + b.vx ** 2 + b.vz ** 2).toBeLessThan(4.05);
    expect(hits.length).toBeGreaterThan(0);
  });

  it('puckar överlappar aldrig när allt stannat', () => {
    const pucks = [0, 1, 2, 3].map((i) => shoot({ x: (i % 2) * 0.03, z: -1 - i * 0.07 }, i));
    pucks.push(shoot({ z: 1, vz: -2.4 }, 9));
    run(pucks);
    for (const a of pucks) {
      for (const b of pucks) {
        if (a.id < b.id && a.mode === 'board' && b.mode === 'board') expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2 * PUCK.radius - 1e-4);
      }
    }
  });
});

describe('kanten', () => {
  it.each([
    ['långsamt över sidan', { x: 0.2, z: -1, vx: 0.35 }],
    ['snabbt över sidan', { x: 0.1, z: -1, vx: 1.5, vz: -1 }],
    ['lagom över kortsidan', { z: -2.5, vz: -1.2 }],
    ['hårt över kortsidan', { z: -2, vz: -3.5 }],
  ])('faller %s och lägger sig i rännan', (_, shot) => {
    const puck = shoot(shot);
    const t = run([puck], 12);
    expect(t).toBeLessThan(6);
    expect(puck.mode).toBe('air');
    expect(puck.asleep).toBe(true);
    expect(puck.y).toBeGreaterThan(-GUTTER_DEPTH + PUCK.height * 0.4);
    expect(puck.y).toBeLessThan(-GUTTER_DEPTH + PUCK.radius * 1.3);
  });

  it('hänger kvar så länge mitten ligger på bordet', () => {
    const start = -table.length / 2 + 1;
    const puck = shoot({ z: start, vz: -speedFor(1 - 0.01, mu) });
    run([puck]);
    expect(puck.mode).toBe('board');
    expect(puck.z - PUCK.radius).toBeLessThan(-table.length / 2);
  });

  it('en puck som flyger av bordet hamnar på golvet', () => {
    const puck = shoot({ x: 0.2, z: 0, vx: 4.5 });
    run([puck], 15);
    expect(Math.abs(puck.x)).toBeGreaterThan(BOARD_WIDTH);
    expect(puck.y).toBeLessThan(-SURFACE_HEIGHT + 0.05);
    expect(puck.y).toBeGreaterThan(-SURFACE_HEIGHT);
  });
});
