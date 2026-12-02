// Unique texture coordinates for the livery bake: every face of the meshes
// gets its own texels (xatlas: charts cut along creases, flattened and packed).
import createXAtlasModule from 'xatlasjs/dist/node/xatlas.js';
import { Api } from 'xatlasjs/dist/node/api.mjs';

/**
 * @param {{name: string, positions: number[], normals: number[], indices: number[]}[]} meshes
 * @param {{texelsPerUnit: number, padding: number}} options - texels per metre, texels between charts
 * @returns {Promise<{width: number, height: number, meshes: {name: string, xref: Uint32Array, uv: Float32Array, indices: Uint32Array}[]}>}
 *   per mesh: for each new vertex the old vertex it copies, its texture
 *   coordinates (0 to 1 across the atlas) and the triangles over the new vertices
 */
export async function unwrap(meshes, { texelsPerUnit, padding }) {
  const XAtlas = Api(createXAtlasModule);
  const xatlas = await new Promise((resolve) => {
    const api = new XAtlas(() => resolve(api));
  });
  xatlas.createAtlas();
  for (const mesh of meshes) {
    if (mesh.positions.length / 3 > 65535) throw new Error(`${mesh.name}: too many vertices for xatlas.js`);
    xatlas.addMesh(
      Uint16Array.from(mesh.indices),
      Float32Array.from(mesh.positions),
      Float32Array.from(mesh.normals),
      null,
      mesh.name,
      true,
    );
  }
  const atlas = xatlas.generateAtlas(
    { maxIterations: 2 },
    { texelsPerUnit, padding, bilinear: true, rotateChartsToAxis: true },
    true,
  );
  if (atlas.atlasCount !== 1) throw new Error(`xatlas made ${atlas.atlasCount} atlases`);
  const out = atlas.meshes.map((m) => ({
    name: m.mesh,
    xref: Uint32Array.from(m.oldIndexes),
    uv: Float32Array.from(m.vertex.coords1),
    indices: Uint32Array.from(m.index),
  }));
  xatlas.destroyAtlas();
  return { width: atlas.width, height: atlas.height, meshes: out };
}
