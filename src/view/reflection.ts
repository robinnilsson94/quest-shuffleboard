import { Matrix4, Vector2, type MeshBasicMaterial, type Object3D } from 'three';
import { BOARD_WIDTH, type TableSpec } from '../physics/spec';

/** Speglingar ritas efter linjerna och före sanden. */
export const REFLECTION_ORDER = 1;

const shared = {
  planeY: { value: 0 },
  toTable: { value: new Matrix4() },
  halfBoard: { value: new Vector2() },
};

export function updateReflections(root: Object3D, { length }: TableSpec): void {
  root.updateWorldMatrix(true, false);
  shared.planeY.value = root.matrixWorld.elements[13]!;
  shared.toTable.value.copy(root.matrixWorld).invert();
  shared.halfBoard.value.set(BOARD_WIDTH / 2 - 0.004, length / 2 - 0.004);
}

/**
 * Gör om ett material till en spegelbild i spelytan. Varje hörn speglas och projiceras sedan på ytan längs blicken.
 * Då hamnar spegelbilden rätt för varje öga, döljs av det som står framför och klipps vid brädets kant,
 * utan att scenen ritas en gång till. `blur` väljer en suddigare nivå av texturen.
 */
export function reflected(material: MeshBasicMaterial, strength: number, blur = 0): MeshBasicMaterial {
  Object.assign(material, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float planeY;\nuniform mat4 toTable;\nvarying vec3 vOnBoard;\nvarying vec3 vLook;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 real = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          real = instanceMatrix * real;
        #endif
        vec3 image = (modelMatrix * real).xyz;
        image.y = min(planeY - 0.0001, 2.0 * planeY - image.y);
        float share = (cameraPosition.y - planeY) / max(0.0001, cameraPosition.y - image.y);
        vec3 onBoard = mix(cameraPosition, image, share);
        vOnBoard = (toTable * vec4(onBoard, 1.0)).xyz;
        vLook = cameraPosition - onBoard;
        // Under ytan finns inget att spegla.
        gl_Position = cameraPosition.y > planeY + 0.01 ? projectionMatrix * viewMatrix * vec4(onBoard, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 halfBoard;\nvarying vec3 vOnBoard;\nvarying vec3 vLook;')
      .replace('#include <map_fragment>', blur ? `diffuseColor *= texture2D(map, vMapUv, ${blur.toFixed(1)});` : '#include <map_fragment>')
      .replace('#include <opaque_fragment>', `
        if (abs(vOnBoard.x) > halfBoard.x || abs(vOnBoard.z) > halfBoard.y) discard;
        // Lack speglar mest när man ser snett över ytan.
        float grazing = 1.0 - normalize(vLook).y;
        diffuseColor.a = min(0.75, ${strength.toFixed(2)} * (0.06 + 0.75 * pow(grazing, 4.0)));
        ${blur ? 'vec2 edge = smoothstep(vec2(0.0), vec2(0.22), 0.5 - abs(vMapUv - 0.5)); diffuseColor.a *= edge.x * edge.y;' : ''}
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `reflection-${strength}-${blur}`;
  return material;
}
