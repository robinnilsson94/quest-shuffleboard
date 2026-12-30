import { describe, expect, it } from 'vitest';
import { BOARD_WIDTH, CABINET_BOTTOM, GUTTER_END, GUTTER_SIDE, legs, TABLES, WALL } from '../physics/spec';
import { SandGrid } from '../view/sandGrid';
import { tableSolids, Touch } from './touch';

const table = TABLES[1]!;
const solids = tableSolids(table);
const X = BOARD_WIDTH / 2 + GUTTER_SIDE + WALL, Z = table.length / 2 + GUTTER_END + WALL;
const leg = legs(table)[1]!;

describe('känsel mot bordet', () => {
  it.each([
    ['ovanifrån', [0, 0.2, 0], [0, 0.001, 0]],
    ['från vänster', [-X - 0.2, -0.1, 0], [-X - 0.001, -0.1, 0]],
    ['från höger', [X + 0.2, -0.1, 0], [X + 0.001, -0.1, 0]],
    ['från skjutänden', [0, -0.1, Z + 0.2], [0, -0.1, Z + 0.001]],
    ['från poängänden', [0, -0.1, -Z - 0.2], [0, -0.1, -Z - 0.001]],
    ['underifrån', [0, CABINET_BOTTOM - 0.2, 0.3], [0, CABINET_BOTTOM - 0.001, 0.3]],
    ['ett ben', [leg.x + 0.3, -0.5, leg.z], [leg.x + 0.05, -0.5, leg.z]],
  ])('stöter till %s', (_, from, to) => {
    const touch = new Touch();
    const point = ([x, y, z]: number[]) => [{ x: x!, y: y!, z: z! }];
    expect(touch.update(point(from), solids, 0.1).strength).toBe(0);
    const { strength, hit } = touch.update(point(to), solids, 0.1);
    expect(hit).not.toBeNull();
    expect(strength).toBeGreaterThan(0.35);
    // Stilla hand vibrerar inte, men den som dras längs bordet gör det.
    expect(touch.update(point(to), solids, 0.1).strength).toBe(0);
  });

  it('raspar när handen dras längs skivan', () => {
    const touch = new Touch();
    for (const z of [0, 0.01]) touch.update([{ x: 0, y: 0, z }], solids, 0.011);
    const { strength, hit } = touch.update([{ x: 0, y: 0, z: 0.02 }], solids, 0.011);
    expect(hit).toBeNull();
    expect(strength).toBeGreaterThan(0.05);
  });
});

describe('sanden', () => {
  it('plogas där pucken glider, ligger kvar bredvid och strös om', () => {
    const sand = new SandGrid(table, () => 0.5);
    const before = sand.at(0, 0), beside = sand.at(0.15, 0);
    sand.plough(0, 0.5, 0, -0.5);
    expect(sand.at(0, 0)).toBeLessThan(before * 0.6);
    expect(sand.at(0, 0)).toBeGreaterThan(before * 0.1);
    expect(sand.at(0.15, 0)).toBe(beside);
    sand.spread(1);
    expect(sand.at(0, 0)).toBeCloseTo(before, 2);
  });
});
