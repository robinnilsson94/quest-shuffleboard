import { BOARD_WIDTH, PUCK, type TableSpec } from '../physics/spec';

const CELL = 0.004;
/** Andel sand som ligger kvar per steg under pucken; hela passagen lämnar ungefär en fjärdedel. */
const KEEP = 0.915;

/** Hur mycket sand som ligger var på brädet, 0–255. Puckarna plogar spår och lägger lite av sanden i kanterna. */
export class SandGrid {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array<ArrayBuffer>;
  private readonly fresh: Uint8Array;

  constructor(private readonly table: Pick<TableSpec, 'length'>, random: () => number = Math.random) {
    this.width = Math.ceil(BOARD_WIDTH / CELL);
    this.height = Math.ceil(table.length / CELL);
    this.data = new Uint8Array(this.width * this.height);
    this.fresh = new Uint8Array(this.data.length);
    // Ojämnt strött: mjuka fläckar från några slumpade vågor.
    const waves = Array.from({ length: 7 }, (_, i) => ({ a: (random() - 0.5) * (18 + i * 9), b: (random() - 0.5) * (12 + i * 7), c: random() * 6.28 }));
    for (let j = 0; j < this.height; j++) {
      for (let i = 0; i < this.width; i++) {
        const sum = waves.reduce((s, { a, b, c }) => s + Math.sin(a * i * CELL + b * j * CELL + c), 0) / waves.length;
        this.fresh[j * this.width + i] = Math.max(70, Math.min(255, 185 + 190 * sum + 20 * (random() - 0.5)));
      }
    }
    this.data.set(this.fresh);
  }

  /** Strör ny sand. 1 = som från början. */
  spread(amount: number): void {
    for (let i = 0; i < this.data.length; i++) this.data[i] = this.data[i]! + (this.fresh[i]! - this.data[i]!) * amount;
  }

  /** Mängden sand på en punkt, 0–1. */
  at(x: number, z: number): number {
    const i = Math.floor((x + BOARD_WIDTH / 2) / CELL), j = Math.floor((z + this.table.length / 2) / CELL);
    return i < 0 || j < 0 || i >= this.width || j >= this.height ? 0 : this.data[j * this.width + i]! / 255;
  }

  /** En puck har glidit från en punkt till en annan. */
  plough(x0: number, z0: number, x1: number, z1: number): void {
    const steps = Math.min(200, Math.floor(Math.hypot(x1 - x0, z1 - z0) / CELL));
    for (let s = 1; s <= steps; s++) this.press(x0 + ((x1 - x0) * s) / steps, z0 + ((z1 - z0) * s) / steps);
  }

  private press(x: number, z: number): void {
    const cx = (x + BOARD_WIDTH / 2) / CELL, cz = (z + this.table.length / 2) / CELL;
    const r = PUCK.radius / CELL, rim = r * 1.18;
    for (let j = Math.max(0, Math.floor(cz - rim)); j <= Math.min(this.height - 1, cz + rim); j++) {
      for (let i = Math.max(0, Math.floor(cx - rim)); i <= Math.min(this.width - 1, cx + rim); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz);
        const k = j * this.width + i;
        if (d < r) this.data[k] = this.data[k]! * KEEP;
        else if (d < rim) this.data[k] = Math.min(255, this.data[k]! + 5);
      }
    }
  }
}
