import { Raycaster, Vector2, Vector3, type Camera, type Ray } from 'three';
import { TABLES, WAX, type Wax } from '../physics/spec';
import { box, COLORS, createPanel, FONT, TITLE_FONT } from '../view/panel';
import type { Level } from './ai';
import type { Settings } from './settings';

export type MenuAction = 'close' | 'move' | 'restart' | 'quit' | 'changed';

interface Button { x: number; y: number; w: number; h: number; text: string; on: boolean; pick(): MenuAction }

const PX = 1024, PY = 880;
const ROW = 104, TOP = 128, LEFT = 330;

/** Meny på en platta framför spelaren. Man pekar och trycker på avtryckaren. */
export class Menu {
  private readonly panel = createPanel(0.72, PX, PY, true);
  readonly mesh = this.panel.mesh;
  private buttons: Button[] = [];
  private hover = -1;
  private readonly raycaster = new Raycaster();

  constructor(private readonly settings: Settings) {
    this.mesh.visible = false;
  }

  get open(): boolean {
    return this.mesh.visible;
  }

  show(head: Vector3, forward: Vector3): void {
    const flat = new Vector3(forward.x, 0, forward.z).normalize();
    this.mesh.position.copy(head).addScaledVector(flat, 0.95).add(new Vector3(0, -0.12, 0));
    this.mesh.lookAt(head.x, this.mesh.position.y + 0.1, head.z);
    this.mesh.visible = true;
    this.hover = -1;
    this.layout();
    this.draw();
  }

  hide(): void {
    this.mesh.visible = false;
  }

  private layout(): void {
    const { settings } = this;
    this.buttons = [];
    const row = <T>(index: number, values: readonly T[], label: (v: T) => string, current: T, set: (v: T) => void): void => {
      const gap = 12, w = (PX - LEFT - 40 - gap * (values.length - 1)) / values.length;
      values.forEach((value, i) => this.buttons.push({
        x: LEFT + i * (w + gap), y: TOP + index * ROW, w, h: 80, text: label(value), on: value === current,
        pick: () => {
          set(value);
          return 'changed';
        },
      }));
    };
    row(0, TABLES.map((_, i) => i), (i) => TABLES[i]!.label, settings.table, (v) => (settings.table = v));
    row(1, Object.keys(WAX) as Wax[], capital, settings.wax, (v) => (settings.wax = v));
    row(2, ['lätt', 'medel', 'svår'] as Level[], capital, settings.level, (v) => (settings.level = v));
    row(3, ['vänster', 'höger'] as const, capital, settings.side, (v) => (settings.side = v));
    row(4, [7, 15, 21] as const, String, settings.target, (v) => (settings.target = v));
    const wide = (x: number, y: number, w: number, text: string, action: MenuAction): void => {
      this.buttons.push({ x, y, w, h: 84, text, on: action === 'close', pick: () => action });
    };
    wide(40, 664, 464, 'Flytta bordet', 'move');
    wide(520, 664, 464, 'Börja om', 'restart');
    wide(40, 764, 464, 'Avsluta', 'quit');
    wide(520, 764, 464, 'Fortsätt spela', 'close');
  }

  private draw(): void {
    const { context: c, texture } = this.panel;
    c.clearRect(0, 0, PX, PY);
    box(c, 0, 0, PX, PY, 40, COLORS.glass);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillStyle = COLORS.accent;
    c.font = `700 72px ${TITLE_FONT}`;
    c.fillText('Shuffleboard', 40, 66);
    c.fillStyle = COLORS.soft;
    c.font = `600 38px ${FONT}`;
    ['Bordets längd', 'Bordets fart', 'Kims nivå', 'Kims sida', 'Spela till'].forEach((label, i) => c.fillText(label, 40, TOP + i * ROW + 42));
    c.textAlign = 'center';
    this.buttons.forEach(({ x, y, w, h, text, on }, i) => {
      box(c, x, y, w, h, 18, on ? COLORS.accent : i === this.hover ? COLORS.tileHover : COLORS.tile);
      c.fillStyle = on ? COLORS.onAccent : COLORS.text;
      c.font = `600 38px ${FONT}`;
      c.fillText(text, x + w / 2, y + h / 2 + 2, w - 12);
    });
    texture.needsUpdate = true;
  }

  /** Avståndet till menyn längs strålen, eller 0 om den missar. */
  point(ray: Ray): number {
    this.raycaster.ray.copy(ray);
    return this.aim();
  }

  pointFromScreen(at: Vector2, camera: Camera): number {
    this.raycaster.setFromCamera(at, camera);
    return this.aim();
  }

  private aim(): number {
    this.mesh.updateWorldMatrix(true, false);
    const hit = this.raycaster.intersectObject(this.mesh)[0];
    const x = (hit?.uv?.x ?? -1) * PX, y = (1 - (hit?.uv?.y ?? 2)) * PY;
    const hover = this.buttons.findIndex((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    if (hover !== this.hover) {
      this.hover = hover;
      this.draw();
    }
    return hit?.distance ?? 0;
  }

  press(): MenuAction | null {
    const action = this.buttons[this.hover]?.pick() ?? null;
    if (action === 'changed') {
      this.layout();
      this.draw();
    }
    return action;
  }
}

const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);
