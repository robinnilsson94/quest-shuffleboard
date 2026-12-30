const SIZE = 40;
/** Halva fönstret för hastighetsanpassningen. */
const HALF_WINDOW = 0.025;
/** Så långt bakåt söks handens toppfart: knappen släpps ofta en aning efter att handen bromsat in. */
const LOOKBACK = 0.07;
const MAX_SPEED = 6;
const MAX_SPIN = 45;

export interface Release { vx: number; vz: number; spin: number }

/** Mäter handens fart över bordet i släppet. Farten är 1:1 med handens. */
export class SlideTracker {
  private readonly samples: { t: number; x: number; z: number; yaw: number }[] = [];

  reset(): void {
    this.samples.length = 0;
  }

  add(t: number, x: number, z: number, yaw: number): void {
    const last = this.samples.at(-1);
    if (last && t <= last.t) return;
    // Vinkeln packas upp så att den inte hoppar vid ±180°.
    if (last) yaw += Math.round((last.yaw - yaw) / (2 * Math.PI)) * 2 * Math.PI;
    this.samples.push({ t, x, z, yaw });
    if (this.samples.length > SIZE) this.samples.shift();
  }

  release(): Release {
    const now = this.samples.at(-1)?.t ?? 0;
    let best: Release = { vx: 0, vz: 0, spin: 0 };
    let top = 0;
    for (const { t } of this.samples) {
      if (now - t > LOOKBACK) continue;
      const fit = this.fit(t);
      if (!fit) continue;
      const speed = Math.hypot(fit.vx, fit.vz);
      if (speed > top) {
        top = speed;
        best = fit;
      }
    }
    const k = Math.min(1, MAX_SPEED / (top || 1));
    return { vx: best.vx * k, vz: best.vz * k, spin: Math.max(-MAX_SPIN, Math.min(MAX_SPIN, best.spin)) };
  }

  /** Minsta kvadrat-anpassning kring en tidpunkt. Dämpar skakningar i spårningen. */
  private fit(center: number): Release | null {
    const near = this.samples.filter(({ t }) => Math.abs(t - center) <= HALF_WINDOW);
    if (near.length < 3) return null;
    const mean = near.reduce((s, { t }) => s + t, 0) / near.length;
    let tt = 0, x = 0, z = 0, yaw = 0;
    for (const s of near) {
      const d = s.t - mean;
      tt += d * d;
      x += d * s.x;
      z += d * s.z;
      yaw += d * s.yaw;
    }
    return tt > 1e-9 ? { vx: x / tt, vz: z / tt, spin: yaw / tt } : null;
  }
}
