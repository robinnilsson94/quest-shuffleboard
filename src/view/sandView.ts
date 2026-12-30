import { DataTexture, LinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry, RedFormat, UnsignedByteType, type Texture } from 'three';
import { BOARD_WIDTH, PUCK, type TableSpec } from '../physics/spec';
import type { Puck } from '../physics/world';
import { REFLECTION_ORDER } from './reflection';
import { SandGrid } from './sandGrid';

/** Rutans storlek i meter. */
const TILE = 0.2;

/** Sanden på brädet. Ligger ovanpå lack och speglingar, och tunnas ut där puckarna glidit. */
export class SandView {
  readonly mesh: Mesh<PlaneGeometry, MeshStandardMaterial>;
  private readonly grid: SandGrid;
  private readonly amount: DataTexture;
  private readonly last = new Map<number, { x: number; z: number }>();

  constructor(table: TableSpec, grains: Texture) {
    this.grid = new SandGrid(table);
    const { width, height, data } = this.grid;
    this.amount = new DataTexture(data, width, height, RedFormat, UnsignedByteType);
    this.amount.minFilter = this.amount.magFilter = LinearFilter;
    this.amount.unpackAlignment = 1;
    this.amount.needsUpdate = true;
    const material = new MeshStandardMaterial({
      map: grains, roughness: 0.75, envMapIntensity: 0.8, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.amount = { value: this.amount };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D amount;')
        .replace('#include <map_fragment>', `
          vec3 grain = texture2D(map, vMapUv * vec2(${(BOARD_WIDTH / TILE).toFixed(4)}, ${(table.length / TILE).toFixed(4)})).rgb;
          float sand = texture2D(amount, vMapUv).r;
          // Blandade korn: gyllenbrunt majsmjöl och ljusa silikonkulor.
          diffuseColor.rgb = mix(vec3(0.33, 0.17, 0.055), vec3(0.95, 0.88, 0.72), step(0.68, fract(grain.g * 7.31))) * grain.r;
          // Varje korn har ett eget tröskelvärde, så att de försvinner ett och ett.
          diffuseColor.a = grain.b * smoothstep(grain.g - 0.12, grain.g + 0.12, sand) * 0.95;`);
    };
    const geometry = new PlaneGeometry(BOARD_WIDTH - 0.008, table.length - 0.008).rotateX(-Math.PI / 2);
    // V följer bordets Z, som rutnätet.
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.mesh = new Mesh(geometry, material);
    this.mesh.position.y = 0.0004;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = REFLECTION_ORDER + 1;
  }

  spread(amount: number): void {
    this.grid.spread(amount);
    this.last.clear();
    this.amount.needsUpdate = true;
  }

  update(pucks: readonly Puck[]): void {
    for (const { id, mode, x, y, z } of pucks) {
      if (mode !== 'board' || y > PUCK.height / 2 + 0.002) {
        this.last.delete(id);
        continue;
      }
      const from = this.last.get(id);
      if (!from) {
        this.last.set(id, { x, z });
        continue;
      }
      if (Math.hypot(x - from.x, z - from.z) < 0.004) continue;
      this.grid.plough(from.x, from.z, x, z);
      from.x = x;
      from.z = z;
      this.amount.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.amount.dispose();
  }
}
