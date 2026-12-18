import { Mesh, type Material, type Object3D, type Texture } from 'three';

function isTexture(value: unknown): value is Texture {
  return typeof value === 'object' && value !== null && (value as Texture).isTexture === true;
}

/** Disposes a material and every texture it references (map, normalMap, uniforms...). */
export function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (isTexture(value)) value.dispose();
  }
  const uniforms = (material as { uniforms?: Record<string, { value: unknown }> }).uniforms;
  if (uniforms) {
    for (const { value } of Object.values(uniforms)) {
      if (isTexture(value)) value.dispose();
    }
  }
  material.dispose();
}

/**
 * Frees the GPU resources (geometries, materials, textures) of an object tree.
 * Don't call this on clones that share resources with objects still in use.
 */
export function disposeObject3D(root: Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    (object.geometry as { dispose(): void }).dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials as Material[]) disposeMaterial(material);
  });
}
