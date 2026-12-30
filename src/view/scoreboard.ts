import { BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three';
import { BACKSTOP, GUTTER_END, WALL, type TableSpec } from '../physics/spec';
import type { Owner } from '../physics/world';
import { box, createPanel, FONT, TITLE_FONT } from './panel';
import { reflected, REFLECTION_ORDER } from './reflection';

export interface ScoreState {
  score: Record<Owner, number>;
  left: Record<Owner, number>;
  turn: Owner | null;
  /** Har sista skottet i omgången. */
  hammer: Owner;
  target: number;
  message: string;
}

const WIDTH = 0.62;
const PX = 1024, PY = 470;
const HEIGHT = (WIDTH * PY) / PX;
const TINT: Record<Owner, string> = { player: '#d8242a', kim: '#2465d6' };
const NAME: Record<Owner, string> = { player: 'DU', kim: 'KIM' };

/** Tavlan på två ben ovanför bortre sargen. */
export class Scoreboard {
  readonly group = new Group();
  private readonly panel = createPanel(WIDTH, PX, PY, false);
  private last = '';

  constructor() {
    const metal = new MeshStandardMaterial({ color: 0x222426, roughness: 0.4, metalness: 0.8 });
    const bottom = 0.2;
    const frame = new Mesh(new BoxGeometry(WIDTH + 0.024, HEIGHT + 0.024, 0.022), metal);
    frame.position.y = bottom + HEIGHT / 2;
    this.panel.mesh.position.set(0, bottom + HEIGHT / 2, 0.0125);
    for (const side of [-1, 1]) {
      const leg = new Mesh(new CylinderGeometry(0.008, 0.008, bottom + 0.06, 12), metal);
      leg.position.set(side * 0.24, (bottom - BACKSTOP) / 2 + 0.03, 0);
      this.group.add(leg);
    }
    // Spegelbilden är suddig, eftersom tavlan sitter högt över en matt lack.
    const mirror = new Mesh(new PlaneGeometry(WIDTH + 0.024, HEIGHT + 0.024), reflected(new MeshBasicMaterial({ map: this.panel.texture, side: DoubleSide }), 1, 3.5));
    mirror.position.copy(this.panel.mesh.position);
    mirror.renderOrder = REFLECTION_ORDER;
    mirror.frustumCulled = false;
    this.group.add(frame, this.panel.mesh, mirror);
  }

  place({ length }: TableSpec): void {
    this.group.position.set(0, 0, -(length / 2 + GUTTER_END + WALL / 2));
    // Större på långa bord, så att siffrorna går att läsa.
    this.group.scale.setScalar(Math.min(2.1, 0.35 + length * 0.31));
  }

  show(state: ScoreState): void {
    const key = JSON.stringify(state);
    if (key === this.last) return;
    this.last = key;
    const { context: c, texture } = this.panel;
    c.fillStyle = '#0c0f12';
    c.fillRect(0, 0, PX, PY);
    c.textBaseline = 'middle';
    (['player', 'kim'] as const).forEach((owner, i) => {
      const x = i * (PX / 2);
      const active = state.turn === owner;
      box(c, x + 16, 16, PX / 2 - 32, 296, 22, active ? '#262d34' : '#151a1f');
      if (active) box(c, x + 16, 300, PX / 2 - 32, 12, 6, TINT[owner]);
      c.fillStyle = active ? '#ffffff' : '#aeb8c0';
      c.textAlign = 'left';
      c.font = `600 84px ${FONT}`;
      c.fillText(NAME[owner], x + 44, 78);
      if (state.hammer === owner) {
        c.fillStyle = '#ffb238';
        c.font = `600 42px ${FONT}`;
        c.fillText('sista skottet', x + 44, 150);
      }
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.arc(x + 62 + k * 50, 250, 18, 0, Math.PI * 2);
        c.fillStyle = k < state.left[owner] ? TINT[owner] : '#2c343b';
        c.fill();
      }
      c.fillStyle = '#ffffff';
      c.textAlign = 'right';
      c.font = `700 250px ${TITLE_FONT}`;
      c.fillText(String(state.score[owner]), x + PX / 2 - 44, 174);
    });
    c.textAlign = 'center';
    c.fillStyle = '#ffffff';
    c.font = `600 78px ${FONT}`;
    c.fillText(state.message, PX / 2, 392, PX - 60);
    texture.needsUpdate = true;
  }
}
