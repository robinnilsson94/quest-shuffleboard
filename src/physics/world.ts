import {
  BACKSTOP, BOARD_THICKNESS, BOARD_WIDTH, CONCAVITY, GRAVITY, GUTTER_DEPTH, GUTTER_END, GUTTER_SIDE, PUCK, SURFACE_HEIGHT, WALL, type TableSpec,
} from './spec';

export type Owner = 'player' | 'kim';
/** `board`: glider plant på ytan. `air`: tippar, faller eller ligger i rännan. `out`: borttagen ur spelet. */
export type Mode = 'board' | 'air' | 'out';

export interface Puck {
  readonly id: number;
  readonly owner: Owner;
  mode: Mode;
  /** Hålls i en hand: rörs inte av fysiken och krockar inte. */
  held: boolean;
  asleep: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Rotation som kvaternion (x, y, z, w). */
  q: [number, number, number, number];
  wx: number; wy: number; wz: number;
  still: number;
}

export type Hit =
  | { type: 'clack'; x: number; y: number; z: number; speed: number }
  | { type: 'gutter' | 'wood' | 'floor'; x: number; y: number; z: number; speed: number };

export interface Shot {
  x: number; z: number; vx: number; vz: number; spin: number;
}

const { radius: R, height: H, mass: M } = PUCK;
const HALF_W = BOARD_WIDTH / 2;
/** Undersidan är urgröpt, så pucken bärs av en ring nära kanten. */
export const RING = R * 0.82;
/** Pucken är en stålskål med plastlock: mer massa i kanten än en jämn skiva. */
const SPIN_INERTIA = 0.6 * M * R * R;
const TILT_INERTIA = M * (0.3 * R * R + (H * H) / 12);
const RESTITUTION = 0.88;
const RIM_FRICTION = 0.12;

const ringPoints = (n: number): Float64Array => Float64Array.from({ length: n * 2 }, (_, i) => {
  const a = ((i >> 1) + 0.5) * ((Math.PI * 2) / n);
  return i % 2 ? Math.sin(a) : Math.cos(a);
});
const FINE = ringPoints(12);
const COARSE = ringPoints(6);

/** Provpunkter på puckens skal, för fall och stötar mot rännan. */
const SHELL: readonly (readonly [number, number, number])[] = [H / 2, -H / 2].flatMap((y) => [
  ...Array.from({ length: 16 }, (_, i): [number, number, number] => [R * Math.cos((i * Math.PI) / 8), y, R * Math.sin((i * Math.PI) / 8)]),
  ...Array.from({ length: 8 }, (_, i): [number, number, number] => [R * 0.55 * Math.cos((i * Math.PI) / 4), y, R * 0.55 * Math.sin((i * Math.PI) / 4)]),
  [0, y, 0],
]);

interface Box {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  bounce: number;
  friction: number;
  sound: 'gutter' | 'wood' | 'floor';
}

const boxCache = new Map<number, Box[]>();

function boxes({ length }: TableSpec): Box[] {
  const cached = boxCache.get(length);
  if (cached) return cached;
  const hx = HALF_W + GUTTER_SIDE, hz = length / 2 + GUTTER_END;
  const low = -GUTTER_DEPTH - 0.04;
  const box = (min: Box['min'], max: Box['max'], bounce: number, friction: number, sound: Box['sound']): Box => ({ min, max, bounce, friction, sound });
  const list = [
    box([-HALF_W, -BOARD_THICKNESS, -length / 2], [HALF_W, 0, length / 2], 0.3, 0.2, 'wood'),
    box([-hx, low, -hz], [hx, -GUTTER_DEPTH, hz], 0.12, 0.55, 'gutter'),
    box([-hx - WALL, low, -hz - WALL], [-hx, 0, hz + WALL], 0.3, 0.3, 'wood'),
    box([hx, low, -hz - WALL], [hx + WALL, 0, hz + WALL], 0.3, 0.3, 'wood'),
    box([-hx, low, -hz - WALL], [hx, BACKSTOP, -hz], 0.25, 0.3, 'wood'),
    box([-hx, low, hz], [hx, 0, hz + WALL], 0.3, 0.3, 'wood'),
    box([-50, -SURFACE_HEIGHT - 1, -50], [50, -SURFACE_HEIGHT, 50], 0.3, 0.4, 'floor'),
  ];
  boxCache.set(length, list);
  return list;
}

export function createPuck(id: number, owner: Owner): Puck {
  return {
    id, owner, mode: 'out', held: false, asleep: true, x: 0, y: H / 2, z: 0, vx: 0, vy: 0, vz: 0,
    q: [0, 0, 0, 1], wx: 0, wy: 0, wz: 0, still: 0,
  };
}

/** Lägger pucken stilla och plant på en punkt. Höjden är puckens mitt. */
export function lay(puck: Puck, x: number, z: number, y = H / 2, mode: Mode = 'board'): void {
  Object.assign(puck, { x, y, z, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, asleep: true, still: 0, mode, held: false });
  const yaw = 2 * Math.atan2(puck.q[1], puck.q[3]);
  puck.q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
}

export function launch(puck: Puck, { x, z, vx, vz, spin }: Shot): void {
  lay(puck, x, z);
  Object.assign(puck, { vx, vz, wy: spin, asleep: false });
}

/** Ytans höjd: lägst i mitten, noll vid kanten. */
export const surfaceY = (x: number): number => CONCAVITY * ((x * x) / (HALF_W * HALF_W) - 1);

/** Fart som krävs för att glida en sträcka och stanna. */
export const speedFor = (distance: number, mu: number): number => Math.sqrt(2 * mu * GRAVITY * Math.max(0, distance));

export interface StepOptions {
  /** Färre friktionspunkter och ingen fysik i rännan: används när Kim räknar ut sitt skott. */
  rough?: boolean;
  hits?: Hit[];
}

/** Ett tidssteg. 1 ms i spelet, 4 ms när Kim tänker. */
export function step(pucks: readonly Puck[], table: TableSpec, mu: number, dt: number, { rough = false, hits }: StepOptions = {}): void {
  for (const puck of pucks) {
    if (puck.asleep || puck.held || puck.mode === 'out') continue;
    if (puck.mode === 'board') {
      slide(puck, mu, dt, rough ? COARSE : FINE);
      // Tyngdpunkten utanför kanten: pucken tippar.
      if (Math.abs(puck.x) > HALF_W || Math.abs(puck.z) > table.length / 2) {
        puck.mode = rough ? 'out' : 'air';
        puck.still = 0;
      }
    } else tumble(puck, boxes(table), dt, hits);
  }
  collide(pucks, hits);
}

export const moving = (pucks: readonly Puck[]): boolean => pucks.some((p) => !p.asleep && !p.held && p.mode !== 'out');

/**
 * Torr friktion summerad längs bärringen. Varje punkt bromsas mot sin egen rörelseriktning, så en puck som
 * snurrar glider längre. Inbromsningen trycker ner framkanten, vilket ger den svaga skruven i sidled.
 */
function slide(p: Puck, mu: number, dt: number, points: Float64Array): void {
  const n = points.length / 2;
  const speed = Math.hypot(p.vx, p.vz);
  const load = speed > 1e-6 ? (mu * H) / RING / speed : 0;
  let fx = 0, fz = 0, torque = 0;
  for (let i = 0; i < n; i++) {
    const cx = points[2 * i]!, cz = points[2 * i + 1]!;
    const ux = p.vx + p.wy * RING * cz;
    const uz = p.vz - p.wy * RING * cx;
    const u = Math.hypot(ux, uz);
    if (u < 1e-9) continue;
    const pressure = 1 + load * (cx * p.vx + cz * p.vz);
    const ax = (-ux / u) * pressure, az = (-uz / u) * pressure;
    fx += ax;
    fz += az;
    torque += cz * ax - cx * az;
  }
  const a = (mu * GRAVITY) / n;
  const slope = (2 * CONCAVITY * p.x) / (HALF_W * HALF_W);
  const dvx = (fx * a - GRAVITY * slope) * dt, dvz = fz * a * dt;
  const dw = (torque * a * M * RING * dt) / SPIN_INERTIA;
  const slow = speed + Math.abs(p.wy) * RING < 1.5 * mu * GRAVITY * dt;
  if (slow) {
    p.vx = p.vz = p.wy = 0;
    p.asleep = true;
    return;
  }
  p.vx += dvx;
  p.vz += dvz;
  p.wy = Math.abs(dw) > Math.abs(p.wy) && dw * p.wy < 0 ? 0 : p.wy + dw;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  p.y = H / 2 + surfaceY(Math.min(HALF_W, Math.abs(p.x)));
  turn(p, dt);
}

function turn(p: Puck, dt: number): void {
  const [x, y, z, w] = p.q;
  const h = dt / 2;
  const nx = x + h * (p.wx * w + p.wy * z - p.wz * y);
  const ny = y + h * (p.wy * w + p.wz * x - p.wx * z);
  const nz = z + h * (p.wz * w + p.wx * y - p.wy * x);
  const nw = w - h * (p.wx * x + p.wy * y + p.wz * z);
  const s = 1 / Math.hypot(nx, ny, nz, nw);
  p.q[0] = nx * s; p.q[1] = ny * s; p.q[2] = nz * s; p.q[3] = nw * s;
}

/** Invers tröghet gånger vridmoment, för en rotationssymmetrisk kropp med axeln (ax, ay, az). */
function spinUp(p: Puck, tx: number, ty: number, tz: number, ax: number, ay: number, az: number): void {
  const along = tx * ax + ty * ay + tz * az;
  const k = along * (1 / SPIN_INERTIA - 1 / TILT_INERTIA);
  p.wx += tx / TILT_INERTIA + ax * k;
  p.wy += ty / TILT_INERTIA + ay * k;
  p.wz += tz / TILT_INERTIA + az * k;
}

function invMassAt(rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, ax: number, ay: number, az: number): number {
  const tx = ry * nz - rz * ny, ty = rz * nx - rx * nz, tz = rx * ny - ry * nx;
  const along = tx * ax + ty * ay + tz * az;
  return 1 / M + (tx * tx + ty * ty + tz * tz) / TILT_INERTIA + along * along * (1 / SPIN_INERTIA - 1 / TILT_INERTIA);
}

/** Stel kropp mot rännans väggar och botten, eller mot golvet om pucken flyger av bordet. */
function tumble(p: Puck, walls: readonly Box[], dt: number, hits?: Hit[]): void {
  p.vy -= GRAVITY * dt;
  let touching = false;
  let pushX = 0, pushY = 0, pushZ = 0, deepest = 0;
  const [qx, qy, qz, qw] = p.q;
  // Kroppens axlar i världen.
  const xx = 1 - 2 * (qy * qy + qz * qz), xy = 2 * (qx * qy + qw * qz), xz = 2 * (qx * qz - qw * qy);
  const yx = 2 * (qx * qy - qw * qz), yy = 1 - 2 * (qx * qx + qz * qz), yz = 2 * (qy * qz + qw * qx);
  const zx = 2 * (qx * qz + qw * qy), zy = 2 * (qy * qz - qw * qx), zz = 1 - 2 * (qx * qx + qy * qy);
  for (const box of walls) {
    if (p.x + R < box.min[0] || p.x - R > box.max[0] || p.y + R < box.min[1] || p.y - R > box.max[1]
      || p.z + R < box.min[2] || p.z - R > box.max[2]) continue;
    for (const [lx, ly, lz] of SHELL) {
      const rx = xx * lx + yx * ly + zx * lz, ry = xy * lx + yy * ly + zy * lz, rz = xz * lx + yz * ly + zz * lz;
      const wx = p.x + rx, wy = p.y + ry, wz = p.z + rz;
      const left = wx - box.min[0], right = box.max[0] - wx, below = wy - box.min[1], above = box.max[1] - wy;
      const back = wz - box.min[2], front = box.max[2] - wz;
      if (left < 0 || right < 0 || below < 0 || above < 0 || back < 0 || front < 0) continue;
      const depth = Math.min(left, right, above, back, front);
      let nx = 0, ny = 0, nz = 0;
      if (depth === above) ny = 1;
      else if (depth === left) nx = -1;
      else if (depth === right) nx = 1;
      else if (depth === back) nz = -1;
      else nz = 1;
      touching = true;
      if (depth > deepest) {
        deepest = depth;
        pushX = nx * depth; pushY = ny * depth; pushZ = nz * depth;
      }
      let ux = p.vx + p.wy * rz - p.wz * ry, uy = p.vy + p.wz * rx - p.wx * rz, uz = p.vz + p.wx * ry - p.wy * rx;
      const vn = ux * nx + uy * ny + uz * nz;
      if (vn >= 0) continue;
      const j = (-(1 + (vn < -0.2 ? box.bounce : 0)) * vn) / invMassAt(rx, ry, rz, nx, ny, nz, yx, yy, yz);
      if (vn < -0.25) hits?.push({ type: box.sound, x: wx, y: wy, z: wz, speed: -vn });
      ux -= vn * nx; uy -= vn * ny; uz -= vn * nz;
      const ut = Math.hypot(ux, uy, uz);
      let jx = j * nx, jy = j * ny, jz = j * nz;
      if (ut > 1e-6) {
        ux /= ut; uy /= ut; uz /= ut;
        const jt = Math.min(box.friction * j, ut / invMassAt(rx, ry, rz, ux, uy, uz, yx, yy, yz));
        jx -= jt * ux; jy -= jt * uy; jz -= jt * uz;
      }
      p.vx += jx / M; p.vy += jy / M; p.vz += jz / M;
      spinUp(p, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx, yx, yy, yz);
    }
  }
  p.x += p.vx * dt + pushX * 0.3;
  p.y += p.vy * dt + pushY * 0.3;
  p.z += p.vz * dt + pushZ * 0.3;
  if (touching) {
    // Filten i rännan dämpar rullning och skrammel.
    const damp = 1 - 2.5 * dt;
    p.wx *= damp; p.wy *= damp; p.wz *= damp;
  }
  turn(p, dt);
  const energy = p.vx * p.vx + p.vy * p.vy + p.vz * p.vz + (p.wx * p.wx + p.wy * p.wy + p.wz * p.wz) * R * R;
  p.still = touching && energy < 0.0025 ? p.still + dt : Math.max(0, p.still - dt);
  if (p.still > 0.12) {
    p.asleep = true;
    p.vx = p.vy = p.vz = p.wx = p.wy = p.wz = 0;
  }
}

/** Stål mot stål. Stöten går längs linjen mellan mittpunkterna, med lite friktion i kanten som för över snurr. */
function collide(pucks: readonly Puck[], hits?: Hit[]): void {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < pucks.length; i++) {
      const a = pucks[i]!;
      if (a.mode === 'out' || a.held) continue;
      for (let k = i + 1; k < pucks.length; k++) {
        const b = pucks[k]!;
        if (b.mode === 'out' || b.held || (a.asleep && b.asleep)) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= 4 * R * R || Math.abs(a.y - b.y) > H * 0.9) continue;
        const d = Math.sqrt(d2) || 1e-6;
        const nx = d2 ? dx / d : 1, nz = dz / d;
        const overlap = (2 * R - d) / 2 + 1e-7;
        a.x -= nx * overlap; a.z -= nz * overlap;
        b.x += nx * overlap; b.z += nz * overlap;
        const ux = b.vx - a.vx, uz = b.vz - a.vz;
        const vn = ux * nx + uz * nz;
        if (vn >= 0) continue;
        const soft = a.mode === 'air' || b.mode === 'air' ? 0.4 : RESTITUTION;
        const j = (-(1 + (vn < -0.02 ? soft : 0)) * vn * M) / 2;
        // Kanternas inbördes fart i sidled, inklusive snurr.
        const tx = -nz, tz = nx;
        const vt = ux * tx + uz * tz + (a.wy + b.wy) * R;
        const jt = Math.max(-RIM_FRICTION * j, Math.min(RIM_FRICTION * j, -vt / (2 / M + (2 * R * R) / SPIN_INERTIA)));
        const jx = j * nx + jt * tx, jz = j * nz + jt * tz;
        a.vx -= jx / M; a.vz -= jz / M;
        b.vx += jx / M; b.vz += jz / M;
        a.wy += (jt * R) / SPIN_INERTIA;
        b.wy += (jt * R) / SPIN_INERTIA;
        a.asleep = b.asleep = false;
        a.still = b.still = 0;
        if (vn < -0.02) hits?.push({ type: 'clack', x: a.x + nx * R, y: a.y, z: a.z + nz * R, speed: -vn });
      }
    }
  }
}
