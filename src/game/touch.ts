import {
  BACKSTOP, BOARD_THICKNESS, BOARD_WIDTH, CABINET_BOTTOM, GUTTER_DEPTH, GUTTER_END, GUTTER_SIDE, LEG, legs, SURFACE_HEIGHT, WALL, type TableSpec,
} from '../physics/spec';

interface Point { x: number; y: number; z: number }
export type Solid = readonly [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number];

/** Handens hud känner bordet några millimeter innan punkten är inne i det. */
const SKIN = 0.008;

/** Bordets massiva delar: skiva, sarg, botten och ben. */
export function tableSolids(table: TableSpec): Solid[] {
  const w = BOARD_WIDTH / 2, l = table.length / 2;
  const x = w + GUTTER_SIDE, z = l + GUTTER_END, X = x + WALL, Z = z + WALL;
  return [
    [-w, w, -BOARD_THICKNESS, 0, -l, l],
    [-X, X, CABINET_BOTTOM, -GUTTER_DEPTH, -Z, Z],
    [-X, -x, CABINET_BOTTOM, 0, -Z, Z], [x, X, CABINET_BOTTOM, 0, -Z, Z],
    [-x, x, CABINET_BOTTOM, 0, z, Z], [-x, x, CABINET_BOTTOM, BACKSTOP, -Z, -z],
    ...legs(table).map(({ x: cx, z: cz }): Solid => [cx - LEG, cx + LEG, -SURFACE_HEIGHT, CABINET_BOTTOM, cz - LEG, cz + LEG]),
  ];
}

const inside = ({ x, y, z }: Point, [x0, x1, y0, y1, z0, z1]: Solid): boolean =>
  x > x0 - SKIN && x < x1 + SKIN && y > y0 - SKIN && y < y1 + SKIN && z > z0 - SKIN && z < z1 + SKIN;

/** Känseln i en hand: en tydlig stöt vid kontakt och ett svagt rasp när handen dras längs bordet. */
export class Touch {
  private last: Point[] = [];
  private contact: boolean[] = [];

  update(points: readonly Point[], solids: readonly Solid[], dt: number): { strength: number; hit: Point | null } {
    let hit: Point | null = null;
    let impact = 0, rub = 0;
    points.forEach((p, i) => {
      const before = this.last[i];
      const speed = before && dt > 0 ? Math.hypot(p.x - before.x, p.y - before.y, p.z - before.z) / dt : 0;
      const now = solids.some((solid) => inside(p, solid));
      if (now && !this.contact[i] && before) {
        if (speed >= impact) hit = p;
        impact = Math.max(impact, speed, 0.01);
      } else if (now) rub = Math.max(rub, speed);
      this.contact[i] = now;
      this.last[i] = { x: p.x, y: p.y, z: p.z };
    });
    if (hit) return { strength: Math.min(1, 0.35 + impact * 0.5), hit };
    return { strength: rub > 0.04 ? Math.min(0.22, 0.06 + rub * 0.12) : 0, hit: null };
  }
}
