import { BOARD_WIDTH, GRAVITY, PUCK, THREE_LINE, TWO_LINE, type TableSpec } from '../physics/spec';
import { createPuck, launch, moving, speedFor, step, type Puck, type Shot } from '../physics/world';
import { pastFoul, scoreFrame } from './rules';

export type Level = 'lätt' | 'medel' | 'svår';

/** Hur mycket Kims hand darrar: vinkel i radianer och fart i andelar, som standardavvikelse. */
export const SKILL: Record<Level, { angle: number; speed: number }> = {
  'lätt': { angle: 0.024, speed: 0.075 },
  medel: { angle: 0.013, speed: 0.042 },
  'svår': { angle: 0.006, speed: 0.02 },
};

const STEP = 0.004;
const TRIALS = 5;

export interface Situation {
  pucks: readonly Puck[];
  table: TableSpec;
  mu: number;
  /** Skott kvar i omgången efter det här. */
  left: number;
  startX: number;
  startZ: number;
}

const copy = (p: Puck): Puck => ({ ...p, q: [...p.q] });

/** Normalfördelat slumptal. */
const gauss = (random: () => number): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

export function shake(shot: Shot, level: Level, random: () => number = Math.random): Shot {
  const { angle, speed } = SKILL[level];
  const a = gauss(random) * angle, k = 1 + gauss(random) * speed;
  const cos = Math.cos(a) * k, sin = Math.sin(a) * k;
  return { ...shot, vx: shot.vx * cos - shot.vz * sin, vz: shot.vx * sin + shot.vz * cos };
}

/** Spelar upp ett skott i förväg och säger hur bra läget blir för Kim. */
export function tryShot({ pucks, table, mu, left }: Situation, shot: Shot): number {
  const world = pucks.filter((p) => p.mode === 'board' && !p.held).map(copy);
  const puck = createPuck(99, 'kim');
  launch(puck, shot);
  world.push(puck);
  for (let t = 0; t < 14 && moving(world); t += STEP) step(world, table, mu, STEP, { rough: true });
  for (const p of world) if (!pastFoul(p, table)) p.mode = 'out';
  const { winner, points } = scoreFrame(world, table);
  const now = winner === 'kim' ? points : -points;
  if (left === 0) return now;
  // Med skott kvar är poängen inte säkrade: värdera även antal puckar och hur djupt de ligger.
  let position = 0;
  for (const p of world) {
    if (p.mode === 'out') continue;
    const deep = 1 - (p.z + table.length / 2) / table.foul;
    position += (p.owner === 'kim' ? 1 : -1) * (0.35 + 0.65 * deep);
  }
  return now * (left > 3 ? 0.55 : 0.8) + position;
}

function candidates({ pucks, table, mu, startX, startZ }: Situation): Shot[] {
  const shots: Shot[] = [];
  const end = -table.length / 2;
  const towards = (x: number, z: number, speed: number): void => {
    const dx = x - startX, dz = z - startZ, d = Math.hypot(dx, dz);
    shots.push({ x: startX, z: startZ, vx: (dx / d) * speed, vz: (dz / d) * speed, spin: 0 });
  };
  const lanes = [-0.32, -0.16, 0, 0.16, 0.32].map((k) => k * BOARD_WIDTH);
  const depths = [THREE_LINE * 0.62, (THREE_LINE + TWO_LINE) / 2, TWO_LINE + 0.12, table.foul * 0.6];
  for (const x of lanes) {
    for (const depth of depths) {
      const z = end + depth;
      towards(x, z, speedFor(Math.hypot(x - startX, z - startZ), mu));
    }
  }
  for (const p of pucks) {
    if (p.mode !== 'board' || p.held) continue;
    const d = Math.hypot(p.x - startX, p.z - startZ);
    // Slå bort motståndaren hårt, eller putta fram en egen puck.
    const arrivals = p.owner === 'player' ? [0.7, 1.5] : [0.35];
    for (const arrival of arrivals) {
      for (const off of p.owner === 'player' ? [-0.7, 0, 0.7] : [0]) {
        towards(p.x + off * PUCK.radius, p.z, Math.sqrt(2 * mu * GRAVITY * d + arrival * arrival));
      }
    }
  }
  return shots;
}

/** Kim väljer skott. Generatorn ger tillbaka kontrollen efter varje provskott så att bilden inte hackar. */
export function* think(situation: Situation, level: Level, random: () => number = Math.random): Generator<void, Shot> {
  const rated: { shot: Shot; value: number }[] = [];
  for (const shot of candidates(situation)) {
    rated.push({ shot, value: tryShot(situation, shot) });
    yield;
  }
  rated.sort((a, b) => b.value - a.value);
  // De bästa provas igen med Kims egen darrning, så att skott som kräver för mycket precision väljs bort.
  let best = rated[0]!.shot, bestValue = -Infinity;
  for (const { shot } of rated.slice(0, 7)) {
    let sum = 0;
    for (let i = 0; i < TRIALS; i++) {
      sum += tryShot(situation, shake(shot, level, random));
      yield;
    }
    if (sum / TRIALS > bestValue) {
      bestValue = sum / TRIALS;
      best = shot;
    }
  }
  return best;
}
