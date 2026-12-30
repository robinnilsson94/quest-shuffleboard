import { AnimationMixer, Euler, Group, LoopOnce, LoopRepeat, Mesh, Quaternion, SkinnedMesh, Sphere, Vector3, type AnimationAction, type Object3D } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BOARD_WIDTH, GUTTER_SIDE, SURFACE_HEIGHT, WALL, type TableSpec } from '../physics/spec';
import { basisOf, gripRotation, measureGrip, type GripFrame } from './puckGrip';

export type Mood = 'idle' | 'celebrate' | 'disappointed';
const MOODS: readonly Mood[] = ['idle', 'celebrate', 'disappointed'];
const FADE = 0.35;
const SPINE = ['spine1', 'spine2', 'chest'] as const;
const MAX_LEAN = 0.95;
/** Kims avstånd från sargen. */
const GAP = 0.23;

const q = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion();
const v = new Vector3(), axis = new Vector3();
const UP = new Vector3(0, 1, 0);

/**
 * Kim står vid bordets långsida intill skjutänden och skjuter med handen närmast bordet.
 * Grundrörelsen kommer från animationen; överkropp, arm och blick räknas ut varje bildruta.
 * Kim är modellerad till höger om bordet. Till vänster speglas hela figuren.
 */
export class Kim {
  readonly group = new Group();
  /** Dit handen ska, i bordets koordinater. Null: armen vilar. */
  reach: Vector3 | null = null;
  /** Punkten Kim tittar på, i bordets koordinater. */
  readonly look = new Vector3();
  private readonly target = new Vector3();
  private readonly gaze = new Vector3(0, 1.4, -2);
  private weight = 0;
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<Mood, AnimationAction>();
  private readonly bones = new Map<string, Object3D>();
  private readonly grip: GripFrame;
  private readonly headForward: Vector3;
  private mood: Mood = 'idle';

  static async load(): Promise<Kim> {
    return new Kim(await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/player.glb`));
  }

  private constructor(gltf: GLTF) {
    this.group.name = 'kim';
    this.group.add(gltf.scene);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((object) => {
      this.bones.set(object.name, object);
      if (object instanceof SkinnedMesh) object.boundingSphere = new Sphere(new Vector3(0, 1, 0), 1.7).applyMatrix4(object.matrixWorld.clone().invert());
      if (object instanceof Mesh) object.castShadow = object.receiveShadow = true;
    });
    this.mixer = new AnimationMixer(gltf.scene);
    for (const name of MOODS) {
      const action = this.mixer.clipAction(gltf.animations.find((clip) => clip.name === name)!);
      action.setLoop(name === 'idle' ? LoopRepeat : LoopOnce, Infinity);
      action.clampWhenFinished = true;
      this.actions.set(name, action);
    }
    this.mixer.addEventListener('finished', () => this.feel('idle'));
    this.actions.get('idle')!.play();
    this.mixer.update(0);
    this.grip = measureGrip(gltf.scene, this.bone('hand_l'), 'l');
    this.headForward = new Vector3(0, -0.05, -1).normalize().applyQuaternion(this.rotationOf(this.bone('head'), q).invert());
  }

  place({ length }: TableSpec, side: 1 | -1): void {
    this.group.position.set(side * (BOARD_WIDTH / 2 + GUTTER_SIDE + WALL + GAP), -SURFACE_HEIGHT, length / 2 - 0.2);
    // Lite vriden in mot bordet.
    this.group.rotation.y = side * 0.22;
    this.group.scale.x = side;
  }

  feel(mood: Mood): void {
    if (mood === this.mood) return;
    const from = this.actions.get(this.mood)!, to = this.actions.get(mood)!;
    to.reset().setEffectiveWeight(1).play();
    to.crossFadeFrom(from, FADE, false);
    this.mood = mood;
  }

  /** Sant när handen är framme vid målet. */
  get there(): boolean {
    return this.weight > 0.98;
  }

  update(dt: number): void {
    this.mixer.update(dt);
    const goal = this.reach ? 1 : 0;
    this.weight += Math.sign(goal - this.weight) * Math.min(Math.abs(goal - this.weight), dt / 0.55);
    if (this.reach) this.target.copy(this.reach);
    const w = this.weight * this.weight * (3 - 2 * this.weight);
    this.group.updateMatrix();
    this.relax();
    if (w > 0) this.arm(w);
    this.head(dt);
  }

  /** Grundrörelsens högerhand håller en disc. Här hänger armen som vänsterarmen i stället, speglad. */
  private relax(): void {
    if (this.mood !== 'idle') return;
    const mirrored = (from: string, to: string): Vector3 => {
      const d = this.positionOf(this.bone(`${to}_l`), new Vector3()).sub(this.positionOf(this.bone(`${from}_l`), v));
      return d.setX(-d.x).normalize();
    };
    for (const [bone, end] of [['upperarm', 'lowerarm'], ['lowerarm', 'hand']] as const) {
      const now = this.positionOf(this.bone(`${end}_r`), new Vector3()).sub(this.positionOf(this.bone(`${bone}_r`), v)).normalize();
      this.rotate(this.bone(`${bone}_r`), q.setFromUnitVectors(now, mirrored(bone, end)));
    }
    const now = (from: string, to: string): Vector3 => this.positionOf(this.bone(`${to}_r`), new Vector3()).sub(this.positionOf(this.bone(`${from}_r`), v));
    const goal = basisOf(mirrored('hand', 'middle1'), mirrored('pinky1', 'index1'));
    this.rotate(this.bone('hand_r'), goal.multiply(basisOf(now('hand', 'middle1'), now('pinky1', 'index1')).invert()));
  }

  private bone(name: string): Object3D {
    return this.bones.get(name)!;
  }

  /** Från bordets rymd till figurens egen, ospeglad. */
  private inside(point: Vector3, out: Vector3): Vector3 {
    out.copy(point).sub(this.group.position).applyQuaternion(q3.copy(this.group.quaternion).invert());
    out.x *= this.group.scale.x;
    return out;
  }

  private rotationOf(bone: Object3D, out: Quaternion): Quaternion {
    out.copy(bone.quaternion);
    for (let p = bone.parent; p && p !== this.group; p = p.parent) out.premultiply(p.quaternion);
    return out;
  }

  private positionOf(bone: Object3D, out: Vector3): Vector3 {
    out.set(0, 0, 0);
    for (let p: Object3D | null = bone; p && p !== this.group; p = p.parent) out.applyQuaternion(p.quaternion).add(p.position);
    return out;
  }

  /** Vrider ett ben med en rotation uttryckt i figurens rymd. */
  private rotate(bone: Object3D, turn: Quaternion): void {
    const parent = this.rotationOf(bone.parent!, q2);
    bone.quaternion.premultiply(parent).premultiply(turn).premultiply(parent.invert());
  }

  private arm(w: number): void {
    const upper = this.bone('upperarm_l'), lower = this.bone('lowerarm_l'), hand = this.bone('hand_l');
    const goal = this.inside(this.target, new Vector3());
    const inward = this.group.rotation.y * this.group.scale.x;
    // Gruppens vridning räknas bort så att greppet följer bordet, inte kroppen.
    const palm = gripRotation(this.grip, -1, -inward, new Quaternion());
    const wrist = goal.clone().sub(v.copy(this.grip.middle).applyQuaternion(palm));

    const pivot = this.positionOf(this.bone('spine1'), new Vector3());
    const shoulder = this.positionOf(upper, new Vector3());
    const elbow = this.positionOf(lower, new Vector3());
    const l1 = shoulder.distanceTo(elbow), l2 = elbow.distanceTo(this.positionOf(hand, new Vector3()));
    // Luta överkroppen precis så mycket att armen når, med lite böj kvar i armbågen.
    const lean = this.neededLean(pivot, shoulder, wrist, (l1 + l2) * 0.93);
    axis.crossVectors(UP, v.set(wrist.x - pivot.x, 0, wrist.z - pivot.z)).normalize();
    const turn = new Quaternion().setFromAxisAngle(axis, (lean * w) / SPINE.length);
    for (const name of SPINE) this.rotate(this.bone(name), turn);

    this.positionOf(upper, shoulder);
    this.positionOf(lower, elbow);
    this.positionOf(hand, v);
    const now = v.clone();
    const to = now.lerp(wrist, w);
    const line = to.clone().sub(shoulder);
    const d = Math.min(line.length(), (l1 + l2) * 0.999);
    line.normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    // Armbågen pekar utåt och bakåt.
    const pole = new Vector3(-0.5, 0.15, 0.8).lerp(elbow.clone().sub(shoulder).normalize(), 1 - w);
    pole.addScaledVector(line, -pole.dot(line)).normalize();
    const joint = shoulder.clone().addScaledVector(line, along).addScaledVector(pole, out);
    this.rotate(upper, q.setFromUnitVectors(elbow.sub(shoulder).normalize(), joint.clone().sub(shoulder).normalize()));
    this.positionOf(lower, elbow);
    this.positionOf(hand, v);
    this.rotate(lower, q.setFromUnitVectors(v.sub(elbow).normalize(), shoulder.copy(to).sub(elbow).normalize()));
    const parent = this.rotationOf(hand.parent!, q2).invert();
    hand.quaternion.slerp(parent.multiply(palm), w);
  }

  private neededLean(pivot: Vector3, shoulder: Vector3, wrist: Vector3, reach: number): number {
    axis.crossVectors(UP, v.set(wrist.x - pivot.x, 0, wrist.z - pivot.z)).normalize();
    const arm = shoulder.clone().sub(pivot);
    let low = 0, high = MAX_LEAN;
    const distance = (angle: number): number => v.copy(arm).applyAxisAngle(axis, angle).add(pivot).distanceTo(wrist);
    if (distance(0) <= reach) return 0;
    for (let i = 0; i < 10; i++) {
      const mid = (low + high) / 2;
      if (distance(mid) > reach) low = mid;
      else high = mid;
    }
    return high;
  }

  private head(dt: number): void {
    this.gaze.lerp(this.inside(this.look, v), 1 - Math.exp(-dt * 6));
    const head = this.bone('head'), neck = this.bone('neck');
    const forward = this.headForward.clone().applyQuaternion(this.rotationOf(head, q));
    const want = this.gaze.clone().sub(this.positionOf(head, v)).normalize();
    const full = new Quaternion().setFromUnitVectors(forward, want);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(full.w)));
    const share = angle > 0.9 ? 0.9 / angle : 1;
    // Inget sidlut på huvudet: ta bara gir och nick.
    const e = new Euler().setFromQuaternion(new Quaternion().slerp(full, share), 'YXZ');
    e.z = 0;
    const half = new Quaternion().slerp(new Quaternion().setFromEuler(e), 0.45);
    this.rotate(neck, half);
    this.rotate(head, new Quaternion().slerp(new Quaternion().setFromEuler(e), 0.55));
  }
}
