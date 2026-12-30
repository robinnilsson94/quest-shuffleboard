import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';

/** Lägen i handens rymd: mitten av greppet, linjen tumme till fingrar, och riktningen mot handleden. */
export interface GripFrame {
  middle: Vector3;
  basis: Quaternion;
  span: number;
}

const TIP = 0.02;
const a = new Vector3(), b = new Vector3();
const e1 = new Vector3(), e2 = new Vector3(), e3 = new Vector3();
const matrix = new Matrix4();

/** Rotation vars X-axel följer `across` och vars Y-axel ligger åt `toWrist`-hållet. */
export function basisOf(across: Vector3, toWrist: Vector3): Quaternion {
  e1.copy(across).normalize();
  e2.copy(toWrist).addScaledVector(e1, -toWrist.dot(e1)).normalize();
  e3.crossVectors(e1, e2);
  return new Quaternion().setFromRotationMatrix(matrix.makeBasis(e1, e2, e3));
}

/** Fingertoppen ligger en bit utanför sista leden. */
function tip(root: Object3D, finger: string, side: 'l' | 'r', out: Vector3): Vector3 {
  const last = root.getObjectByName(`${finger}3_${side}`)!, before = root.getObjectByName(`${finger}2_${side}`)!;
  last.getWorldPosition(out);
  before.getWorldPosition(a);
  return out.addScaledVector(b.subVectors(out, a).normalize(), TIP);
}

/** Mäter greppet mellan tumme och pek- och långfinger i den ställning handen har nu, i `space`-objektets rymd. */
export function measureGrip(root: Object3D, space: Object3D, side: 'l' | 'r'): GripFrame {
  root.updateWorldMatrix(true, true);
  const local = (v: Vector3): Vector3 => space.worldToLocal(v);
  const thumb = local(tip(root, 'thumb', side, new Vector3()));
  const fingers = local(tip(root, 'index', side, new Vector3())).add(local(tip(root, 'middle', side, new Vector3()))).multiplyScalar(0.5);
  const wrist = local(root.getObjectByName(`hand_${side}`)!.getWorldPosition(new Vector3()));
  const middle = thumb.clone().add(fingers).multiplyScalar(0.5);
  return { middle, span: thumb.distanceTo(fingers), basis: basisOf(fingers.clone().sub(thumb), wrist.sub(middle)) };
}

const LIFT = 0.62;

/**
 * Handens vridning när den håller en puck på bordet: tummen på insidan, fingrarna på utsidan,
 * handleden bakom och ovanför. `sign` är 1 för högerhand. `yaw` vrider hela greppet kring lodlinjen.
 */
export function gripRotation(frame: GripFrame, sign: 1 | -1, yaw: number, out: Quaternion): Quaternion {
  const across = new Vector3(sign * 0.86, 0, -0.5);
  const back = new Vector3(sign * 0.5, 0, 0.86).multiplyScalar(Math.cos(LIFT)).add(new Vector3(0, Math.sin(LIFT), 0));
  const target = basisOf(across, back);
  out.setFromAxisAngle(a.set(0, 1, 0), yaw).multiply(target).multiply(frame.basis.clone().invert());
  return out;
}
