import {
  BoxGeometry, BufferGeometry, CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, Vector2, ShapeGeometry, Shape, ExtrudeGeometry, Float32BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BACKSTOP, BOARD_THICKNESS, BOARD_WIDTH, GUTTER_DEPTH, GUTTER_END, GUTTER_SIDE, SURFACE_HEIGHT, THREE_LINE, TWO_LINE, WALL, type TableSpec,
} from '../physics/spec';
import { TITLE_FONT } from './panel';

const HALF = BOARD_WIDTH / 2;
const EDGE = 0.004;
const INK = '#1c1410';

export interface TableMaterials {
  board: MeshStandardMaterial;
  cabinet: MeshStandardMaterial;
  felt: MeshStandardMaterial;
  metal: MeshStandardMaterial;
}

export async function loadTableMaterials(anisotropy: number): Promise<TableMaterials> {
  const loader = new TextureLoader();
  const load = async (name: string, color: boolean): Promise<Texture> => {
    const texture = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/${name}.webp`);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = anisotropy;
    if (color) texture.colorSpace = SRGBColorSpace;
    return texture;
  };
  const [board, wax, cabinet, felt] = await Promise.all([load('board', true), load('wax', false), load('cabinet', true), load('felt', true)]);
  return {
    // Metallkanalen i wax.webp är noll, så lacken förblir icke-metall.
    board: new MeshStandardMaterial({ map: board, roughnessMap: wax, roughness: 1, metalness: 0, envMapIntensity: 1 }),
    cabinet: new MeshStandardMaterial({ map: cabinet, roughness: 0.38, envMapIntensity: 0.8 }),
    felt: new MeshStandardMaterial({ map: felt, roughness: 1, envMapIntensity: 0.5 }),
    metal: new MeshStandardMaterial({ color: 0x35373a, roughness: 0.35, metalness: 0.9 }),
  };
}

/** Bygger ett bord med måtten i `spec`. Origo ligger mitt på spelytan. */
export class TableView {
  readonly group = new Group();
  private readonly labels: Texture[] = [];
  private readonly own: { dispose(): void }[] = [];

  constructor(spec: TableSpec, materials: TableMaterials) {
    this.group.name = 'table';
    const { length } = spec;
    const add = (geometry: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial, cast = true): Mesh => {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.own.push(geometry);
      this.group.add(mesh);
      return mesh;
    };
    add(plank(length), materials.board);
    add(cabinet(length), materials.cabinet);
    add(gutter(length), materials.felt, false);
    add(feet(length), materials.metal);
    this.marks(spec);
  }

  dispose(): void {
    for (const item of [...this.own, ...this.labels]) item.dispose();
    this.group.removeFromParent();
  }

  /** Linjer och siffror under lacken. Ligger en hårsmån ovanför träet. */
  private marks({ length, foul }: TableSpec): void {
    const ink = new MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const lines: BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (const [at, width] of [[THREE_LINE, 0.004], [TWO_LINE, 0.004], [foul, 0.006]] as const) {
        lines.push(new PlaneGeometry(BOARD_WIDTH - 2 * EDGE, width).rotateX(-Math.PI / 2).translate(0, 0, side * (length / 2 - at)));
      }
    }
    const merged = mergeGeometries(lines);
    const mesh = new Mesh(merged, ink);
    mesh.position.y = 0.0002;
    this.own.push(merged, ink);
    this.group.add(mesh);
    const number = (text: string, size: number, z: number, end: number): void => {
      const texture = drawNumber(text);
      const material = new MeshBasicMaterial({
        map: texture, color: INK, transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      const geometry = new PlaneGeometry(size, size).rotateX(-Math.PI / 2);
      const plane = new Mesh(geometry, material);
      plane.position.set(0, 0.0003, end * (length / 2 - z));
      // Siffrorna läses från andra änden, där skytten står.
      if (end > 0) plane.rotation.y = Math.PI;
      this.labels.push(texture);
      this.own.push(geometry, material);
      this.group.add(plane);
    };
    for (const end of [-1, 1]) {
      number('3', 0.125, THREE_LINE / 2, end);
      number('2', 0.125, (THREE_LINE + TWO_LINE) / 2, end);
      number('1', 0.16, TWO_LINE + 0.12, end);
    }
  }
}

function drawNumber(text: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `700 250px ${TITLE_FONT}`;
  c.fillText(text, 128, 142);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 16;
  return texture;
}

/** UV i meter: u längs bordet, v tvärs. */
function planarUv(geometry: BufferGeometry, perU: number, perV: number): BufferGeometry {
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    // Ådringen följer den längsta riktningen på varje sida.
    const [u, v] = ay >= ax && ay >= az ? [z, x] : ax >= az ? [z, y] : [x, y];
    uv[2 * i] = u / perU;
    uv[2 * i + 1] = v / perV;
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return geometry;
}

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

/** Plankan med rundad kant, som en utdragen rundad rektangel. */
function plank(length: number): BufferGeometry {
  const w = HALF - EDGE, l = length / 2 - EDGE;
  const shape = new Shape([new Vector2(-w, -l), new Vector2(w, -l), new Vector2(w, l), new Vector2(-w, l)]);
  const geometry = new ExtrudeGeometry(shape, { depth: BOARD_THICKNESS - 2 * EDGE, bevelEnabled: true, bevelSize: EDGE, bevelThickness: EDGE, bevelSegments: 3, steps: 1 })
    .rotateX(-Math.PI / 2).translate(0, -BOARD_THICKNESS + EDGE, 0);
  return planarUv(geometry, 2, BOARD_WIDTH).translate(0, 0, 0);
}

function cabinet(length: number): BufferGeometry {
  const x = HALF + GUTTER_SIDE, z = length / 2 + GUTTER_END;
  const X = x + WALL, Z = z + WALL;
  const low = -0.24;
  const parts = [
    box(-X, -x, low, 0, -Z, Z), box(x, X, low, 0, -Z, Z), box(-x, x, low, 0, z, Z), box(-x, x, low, BACKSTOP, -Z, -z),
    // Profil längs ovankanten och sockeln.
    box(-X - 0.008, -X, -0.035, -0.006, -Z, Z), box(X, X + 0.008, -0.035, -0.006, -Z, Z),
    box(-X - 0.008, -X, low, low + 0.03, -Z, Z), box(X, X + 0.008, low, low + 0.03, -Z, Z),
  ];
  // Benpar: kraftiga stolpar med tvärbalk.
  const pairs = length > 5 ? 4 : length > 3.5 ? 3 : 2;
  const inset = Z - 0.3;
  const floor = -SURFACE_HEIGHT + 0.03;
  for (let i = 0; i < pairs; i++) {
    const at = -inset + (2 * inset * i) / (pairs - 1);
    for (const side of [-1, 1]) {
      const cx = side * (X - 0.09);
      parts.push(box(cx - 0.055, cx + 0.055, floor, low, at - 0.055, at + 0.055));
      parts.push(box(cx - 0.068, cx + 0.068, low - 0.04, low, at - 0.068, at + 0.068));
      parts.push(box(cx - 0.065, cx + 0.065, floor, floor + 0.07, at - 0.065, at + 0.065));
    }
    parts.push(box(-X + 0.14, X - 0.14, floor + 0.1, floor + 0.17, at - 0.025, at + 0.025));
  }
  return planarUv(mergeGeometries(parts), 0.8, 0.8);
}

/** Filtklädd botten och insidor. */
function gutter(length: number): BufferGeometry {
  const x = HALF + GUTTER_SIDE, z = length / 2 + GUTTER_END;
  const y = -GUTTER_DEPTH;
  const t = 0.0015;
  return planarUv(mergeGeometries([
    box(-x, x, y - 0.02, y, -z, z),
    box(-x, -x + t, y, -0.012, -z, z), box(x - t, x, y, -0.012, -z, z),
    box(-x, x, y, -0.012, z - t, z), box(-x, x, y, BACKSTOP - 0.012, -z, -z + t),
  ]), 0.25, 0.25);
}

function feet(length: number): BufferGeometry {
  const X = HALF + GUTTER_SIDE + WALL, inset = length / 2 + GUTTER_END + WALL - 0.3;
  const pairs = length > 5 ? 4 : length > 3.5 ? 3 : 2;
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < pairs; i++) {
    const at = -inset + (2 * inset * i) / (pairs - 1);
    for (const side of [-1, 1]) {
      const cx = side * (X - 0.09);
      parts.push(box(cx - 0.035, cx + 0.035, -SURFACE_HEIGHT, -SURFACE_HEIGHT + 0.03, at - 0.035, at + 0.035));
    }
  }
  return mergeGeometries(parts);
}

/** Mjuk, färdig skugga mot det riktiga golvet. */
export function floorShadow({ length }: TableSpec): Mesh<ShapeGeometry | PlaneGeometry, MeshBasicMaterial> {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const c = canvas.getContext('2d')!;
  const w = BOARD_WIDTH + 2 * (GUTTER_SIDE + WALL), l = length + 2 * (GUTTER_END + WALL);
  const pad = 0.45;
  c.filter = `blur(${(128 * 0.13) / (w + 2 * pad)}px)`;
  c.fillStyle = 'rgba(0,0,0,0.5)';
  const sx = 128 / (w + 2 * pad), sz = 512 / (l + 2 * pad);
  c.fillRect(pad * sx, pad * sz, w * sx, l * sz);
  const texture = new CanvasTexture(canvas);
  const mesh = new Mesh(new PlaneGeometry(w + 2 * pad, l + 2 * pad).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
  mesh.position.y = -SURFACE_HEIGHT + 0.002;
  return mesh;
}
