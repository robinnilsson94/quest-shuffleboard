import { BackSide, CanvasTexture, Color, Group, InstancedMesh, LatheGeometry, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, SRGBColorSpace, Vector2 } from 'three';
import { PUCK, BOARD_WIDTH, type TableSpec } from '../physics/spec';
import { reflected, REFLECTION_ORDER } from './reflection';
import { surfaceY, type Owner, type Puck } from '../physics/world';

const { radius: R, height: H } = PUCK;
export const CAP_COLOR: Record<Owner, number> = { player: 0xa80d12, kim: 0x0b3a94 };

/** Förkromad stålskål med färgat plastlock. Profilen är ritad efter vanliga turneringspuckar. */
const steelProfile = [
  [0, -H / 2 + 0.003], [R * 0.7, -H / 2 + 0.003], [R * 0.76, -H / 2], [R * 0.9, -H / 2], [R * 0.97, -H / 2 + 0.0012], [R, -H / 2 + 0.0035],
  [R, H / 2 - 0.0062], [R * 0.985, H / 2 - 0.0042], [R * 0.93, H / 2 - 0.0018], [R * 0.84, H / 2 - 0.0012], [R * 0.82, H / 2 - 0.003],
] as const;
const capProfile = [[R * 0.82, H / 2 - 0.003], [R * 0.815, H / 2 - 0.0008], [R * 0.79, H / 2], [R * 0.62, H / 2], [R * 0.56, H / 2 - 0.0016], [0, H / 2 - 0.0022]] as const;

const lathe = (profile: readonly (readonly [number, number])[], segments: number): LatheGeometry =>
  new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), segments);

/** Alla puckar i tre ritanrop: stål, lock och skuggfläck. */
export class PuckView {
  readonly group = new Group();
  private readonly steel: InstancedMesh;
  private readonly caps: InstancedMesh;
  private readonly blobs: InstancedMesh;
  /** Puckarnas spegelbild i lacken. */
  private readonly mirror: InstancedMesh;
  private readonly dummy = new Object3D();

  constructor(private readonly pucks: readonly Puck[]) {
    const n = pucks.length;
    this.steel = new InstancedMesh(lathe(steelProfile, 40), new MeshStandardMaterial({ color: 0xd9dcdf, metalness: 1, roughness: 0.14, envMapIntensity: 1.25 }), n);
    this.caps = new InstancedMesh(lathe(capProfile, 40), new MeshStandardMaterial({ roughness: 0.28, envMapIntensity: 0.9 }), n);
    pucks.forEach(({ owner }, i) => this.caps.setColorAt(i, new Color(CAP_COLOR[owner])));
    this.blobs = new InstancedMesh(
      new PlaneGeometry(R * 3, R * 3).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: blob(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), n,
    );
    this.mirror = new InstancedMesh(this.steel.geometry, reflected(new MeshBasicMaterial({ color: 0xaeb2b6, side: BackSide }), 1.5), n);
    this.mirror.instanceMatrix = this.steel.instanceMatrix;
    this.mirror.renderOrder = REFLECTION_ORDER;
    this.mirror.frustumCulled = false;
    this.blobs.renderOrder = REFLECTION_ORDER + 2;
    this.group.add(this.mirror);
    for (const mesh of [this.steel, this.caps]) mesh.castShadow = mesh.receiveShadow = true;
    for (const mesh of [this.steel, this.caps, this.blobs]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  /** `ahead` är tiden sedan senaste fysiksteget, så att rörelsen blir jämn i alla bildfrekvenser. */
  update(table: TableSpec, ahead: number): void {
    const { dummy } = this;
    this.pucks.forEach((p, i) => {
      const k = p.asleep || p.held ? 0 : ahead;
      dummy.position.set(p.x + p.vx * k, p.y + p.vy * k, p.z + p.vz * k);
      dummy.quaternion.set(...p.q);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      this.steel.setMatrixAt(i, dummy.matrix);
      this.caps.setMatrixAt(i, dummy.matrix);
      const over = Math.abs(p.x) < BOARD_WIDTH / 2 - R && Math.abs(p.z) < table.length / 2 - R;
      const near = Math.max(0, 1 - Math.max(0, p.y - H / 2) / 0.06);
      dummy.quaternion.identity();
      dummy.position.y = over ? surfaceY(p.x) + 0.0006 : p.y;
      dummy.scale.setScalar(over && p.y > 0 ? near : 0);
      dummy.updateMatrix();
      this.blobs.setMatrixAt(i, dummy.matrix);
    });
    for (const mesh of [this.steel, this.caps, this.blobs]) mesh.instanceMatrix.needsUpdate = true;
  }
}

function blob(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(64, 64, 34, 64, 64, 62);
  g.addColorStop(0, 'rgba(20,10,4,0.75)');
  g.addColorStop(0.3, 'rgba(20,10,4,0.4)');
  g.addColorStop(1, 'rgba(20,10,4,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

