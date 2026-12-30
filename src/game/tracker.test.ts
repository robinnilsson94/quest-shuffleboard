import { describe, expect, it } from 'vitest';
import { SlideTracker } from './tracker';

describe('släppet', () => {
  it('ger samma fart som handen, trots skakig spårning', () => {
    const tracker = new SlideTracker();
    for (let i = 0; i < 30; i++) tracker.add(i / 90, 0.0004 * (i % 2 ? 1 : -1), (-1.4 * i) / 90, 0);
    const { vx, vz } = tracker.release();
    expect(vz).toBeCloseTo(-1.4, 1);
    expect(Math.abs(vx)).toBeLessThan(0.05);
  });

  it('en hand som hållits still ger ingen fart', () => {
    const tracker = new SlideTracker();
    for (let i = 0; i < 10; i++) tracker.add(i / 90, 0, -i * 0.02, 0);
    for (let i = 10; i < 30; i++) tracker.add(i / 90, 0, -0.18, 0);
    expect(Math.abs(tracker.release().vz)).toBeLessThan(0.05);
  });

  it('mäter handledens vridning förbi ±180°', () => {
    const tracker = new SlideTracker();
    for (let i = 0; i < 20; i++) tracker.add(i / 90, 0, -i * 0.02, ((3 + (i / 90) * 8 + Math.PI) % (2 * Math.PI)) - Math.PI);
    expect(tracker.release().spin).toBeCloseTo(8, 1);
  });
});
