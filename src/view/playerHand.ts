import { Bone, Group, Mesh, MeshStandardMaterial, type Object3D, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

import { gripRotation, measureGrip, type GripFrame } from './puckGrip';

export type HandSide = 'left' | 'right';

interface Joint {
  bone: Object3D;
  open: Quaternion;
  grip: Quaternion;
  point: Quaternion;
}

/** Hur mycket fingrarna sluts när de håller en puck. */
export const PUCK_POSE = 0.2;

let source: Promise<GLTF> | undefined;

/**
 * Spelarens hand. Lägg `group` i kontrollens greppsrymd (renderer.xr.getControllerGrip).
 * Modellen är en högerhand; vänsterhanden är samma nät och texturer, speglade.
 */
export class PlayerHand {
  readonly group = new Group();
  /** Så hålls en puck, uppmätt i handens egen rymd. */
  readonly puckGrip: GripFrame;
  /** Handflatans mitt i kontrollens rymd. Den ligger stilla när handen vrids till pucken. */
  readonly palm = new Vector3();
  /** Handflata och fingertoppar i kontrollens rymd, för känseln mot bordet. */
  readonly feelers: Vector3[];
  /** Vridning som får greppet att peka åt samma håll som den fria handen. */
  readonly trim: number;
  private readonly joints: Joint[] = [];
  private grip = -1;
  private point = -1;

  static async load(side: HandSide): Promise<PlayerHand> {
    source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/hand.glb`);
    try {
      return new PlayerHand(side, await source);
    } catch (error) {
      source = undefined; // låt nästa försök ladda om
      throw error;
    }
  }

  private constructor(side: HandSide, gltf: GLTF) {
    const model = clone(gltf.scene);
    this.group.name = `hand-${side}`;

    model.getObjectByName('discSocket')?.removeFromParent();

    for (const bone of listBones(model)) {
      const [open, grip, point] = ['open', 'grip', 'point'].map((pose) => {
        const clip = gltf.animations.find(({ name }) => name === pose);
        const track = clip?.tracks.find(({ name }) => name === `${bone.name}.quaternion`);
        return track ? new Quaternion().fromArray(track.values) : bone.quaternion.clone();
      });
      const position = gltf.animations[0]?.tracks.find(({ name }) => name === `${bone.name}.position`);
      if (position) bone.position.copy(new Vector3().fromArray(position.values));
      this.joints.push({ bone, open: open!, grip: grip!, point: point! });
    }

    model.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.frustumCulled = false; // alltid nära ögat, och vilolägets gränser stämmer inte
      const material = object.material as MeshStandardMaterial;
      material.envMapIntensity = 0.8;
      fadeSleeve(material);
    });

    if (side === 'left') {
      model.scale.x = -1; // spegling i X
    }

    this.group.add(model);
    this.setPose(PUCK_POSE, 0);
    this.puckGrip = measureGrip(this.group, this.group, 'r');
    this.setPose(0, 0);
    this.group.updateMatrixWorld(true);
    const at = (name: string): Vector3 => this.group.getObjectByName(name)!.getWorldPosition(new Vector3());
    const wrist = at('hand_r'), knuckle = at('middle1_r');
    this.palm.addVectors(wrist, knuckle).multiplyScalar(0.5);
    this.feelers = [this.palm, ...['thumb', 'index', 'middle', 'pinky'].map((finger) => {
      const last = at(`${finger}3_r`);
      return last.add(last.clone().sub(at(`${finger}2_r`)).setLength(0.02));
    })];
    const free = knuckle.sub(wrist);
    const held = free.clone().applyQuaternion(gripRotation(this.puckGrip, side === 'right' ? 1 : -1, 0, new Quaternion()));
    this.trim = Math.atan2(-free.x, -free.z) - Math.atan2(-held.x, -held.z);
  }

  /** grip 0..1: öppen hand till sluten. point 0..1: pekande hand, går före greppet. */
  setPose(grip: number, point: number): void {
    const g = ease(grip);
    const p = ease(point);
    if (g === this.grip && p === this.point) return;
    this.grip = g;
    this.point = p;
    for (const joint of this.joints) {
      joint.bone.quaternion.slerpQuaternions(joint.open, joint.grip, g).slerp(joint.point, p);
    }
  }
}

/** Ärmen löses upp mjukt bakåt i stället för att sluta i en avhuggen ände när armen sträcks. */
function fadeSleeve(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    // Avståndet längs underarmen i modellens viloläge, från handens mitt och bakåt.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vArm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vArm = dot(position - vec3(0.525, 1.075, -0.261), vec3(-0.397, 0.566, 0.723));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vArm;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (smoothstep(0.15, 0.27, vArm) > grain) discard;`);
  };
  material.customProgramCacheKey = () => 'hand-sleeve';
}

function listBones(root: Object3D): Object3D[] {
  const bones: Object3D[] = [];
  root.traverse((object) => {
    if (object instanceof Bone) bones.push(object);
  });
  return bones;
}

function ease(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
