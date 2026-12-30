import { DirectionalLight, Group, Mesh, PlaneGeometry, PMREMGenerator, Scene, ShadowMaterial, Vector3, type WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SURFACE_HEIGHT, type TableSpec } from '../physics/spec';

const MAX_DISTANCE = 6;

/** Rummet: genomskinlig scen, ljus och bordets rot. Rotens origo är spelytans mitt. */
export class Room {
  readonly scene = new Scene();
  readonly root = new Group();
  private readonly light = new DirectionalLight(0xfff1e0, 2);
  private readonly floor = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShadowMaterial({ opacity: 0.22, depthWrite: false }));
  private anchor: XRAnchor | null = null;
  private generation = 0;
  private readonly spot = { x: 0, z: 0, yaw: 0 };

  constructor(private readonly renderer: WebGLRenderer) {
    const pmrem = new PMREMGenerator(renderer);
    const environment = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(environment, 0.03).texture;
    this.scene.environmentIntensity = 0.65;
    environment.dispose();
    pmrem.dispose();
    const { light, floor, root } = this;
    // Ljuset lutar bara längs bordet, så att skuggkartan kan ligga tätt runt det.
    light.position.set(0, 3, 0.9);
    light.castShadow = true;
    light.shadow.radius = 4;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.002;
    floor.position.y = -SURFACE_HEIGHT + 0.004;
    floor.receiveShadow = true;
    root.add(light, light.target, floor);
    this.scene.add(root);
  }

  fit({ length }: TableSpec): void {
    const { light, floor } = this;
    const reach = length / 2 + 0.9;
    light.shadow.mapSize.set(1024, length > 4 ? 4096 : 2048);
    Object.assign(light.shadow.camera, { left: -1.25, right: 1.25, top: reach, bottom: -reach, near: 0.5, far: 6 });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.map?.dispose();
    light.shadow.map = null;
    floor.scale.set(3, 1, length + 2.4);
  }

  /** Ställer bordet med mitten på en golvpunkt. `yaw` 0 betyder att man skjuter mot rummets -Z. */
  put(x: number, z: number, yaw: number): void {
    Object.assign(this.spot, { x, z, yaw });
    this.root.position.set(x, SURFACE_HEIGHT, z);
    this.root.rotation.set(0, yaw, 0);
    this.root.updateMatrixWorld(true);
  }

  get placement(): Readonly<{ x: number; z: number; yaw: number }> {
    return this.spot;
  }

  /** Bordet framför spelaren, med skjutänden närmast. */
  putInFront(head: Vector3, forward: Vector3, { length }: TableSpec): void {
    const yaw = Math.atan2(-forward.x, -forward.z);
    const distance = length / 2 + 0.55;
    this.put(head.x - Math.sin(yaw) * distance, head.z - Math.cos(yaw) * distance, yaw);
  }

  /** Var en stråle träffar golvet, inom rimligt avstånd från huvudet. */
  static onFloor(origin: Vector3, direction: Vector3, head: Vector3, out: Vector3): Vector3 {
    const t = direction.y < -0.02 ? Math.min(30, origin.y / -direction.y) : 30;
    out.set(origin.x + direction.x * t - head.x, 0, origin.z + direction.z * t - head.z).clampLength(0, MAX_DISTANCE);
    return out.setX(out.x + head.x).setZ(out.z + head.z);
  }

  /** Låser bordet i det riktiga rummet. Utan ankare står det kvar i headsetets koordinatsystem. */
  pin(): void {
    this.unpin();
    const frame = this.renderer.xr.getFrame() as XRFrame | null;
    const space = this.renderer.xr.getReferenceSpace();
    if (!frame?.createAnchor || !space) return;
    const generation = this.generation;
    const { x, z, yaw } = this.spot;
    frame.createAnchor(new XRRigidTransform({ x, y: 0, z }, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }), space)?.then((anchor) => {
      if (generation === this.generation) this.anchor = anchor;
      else anchor.delete();
    }).catch(() => {});
  }

  unpin(): void {
    this.generation++;
    this.anchor?.delete();
    this.anchor = null;
  }

  /** Följer ankaret när headsetet förfinar sin karta eller spelaren centrerar om vyn. */
  follow(): void {
    const frame = this.renderer.xr.getFrame() as XRFrame | null;
    const space = this.renderer.xr.getReferenceSpace();
    if (!this.anchor || !frame || !space || !frame.trackedAnchors?.has(this.anchor)) return;
    const pose = frame.getPose(this.anchor.anchorSpace, space);
    if (!pose) return;
    const { position: p, orientation: o } = pose.transform;
    const yaw = 2 * Math.atan2(o.y, o.w);
    const { spot } = this;
    if (Math.hypot(p.x - spot.x, p.z - spot.z) < 0.004 && Math.abs(Math.sin((yaw - spot.yaw) / 2)) < 0.001) return;
    this.put(p.x, p.z, yaw);
  }
}
