import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshPhongMaterial, MeshStandardMaterial, NormalBlending } from "three"
import type { Group, Object3D } from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

type Finish = MeshBasicMaterial | MeshPhongMaterial | MeshStandardMaterial
type Part = Mesh<BufferGeometry, Finish>

// The artist keeps the hierarchy of pivot groups. Only the rigid leaves within
// one pivot are combined, so a moving claw still articulates independently.
export function batchParts(root: Group) {
  function visit(parent: Object3D) {
    const batches = new Map<string, Part[]>()
    for (const child of parent.children) {
      if (child.children.length) visit(child)
      if (!(child instanceof Mesh) || !child.visible || child.children.length || child.userData.dynamic ||
          "isInstancedMesh" in child || "isSkinnedMesh" in child || child.renderOrder) continue
      const m = child.material
      if (!(m instanceof MeshBasicMaterial || m instanceof MeshPhongMaterial || m instanceof MeshStandardMaterial) ||
          m.map || m.transparent || m.vertexColors || m.wireframe || m.alphaMap || m.blending !== NormalBlending ||
          !m.depthTest || !m.depthWrite || child.geometry.attributes.color) continue
      child.updateMatrix()
      if (child.matrix.determinant() <= 0) continue
      const finish = m instanceof MeshBasicMaterial ? "" :
        [m.emissive.getHex(), m.emissiveIntensity, m.flatShading,
          ...(m instanceof MeshPhongMaterial ? [m.shininess, m.specular.getHex()] : [m.metalness, m.roughness])].join(":")
      const key = [m.type, m.side, finish].join(":")
      const batch = batches.get(key)
      if (batch) batch.push(child)
      else batches.set(key, [child])
    }
    for (const parts of batches.values()) {
      if (parts.length < 2) continue
      const geometries = parts.map(({ geometry, material, matrix }) => {
        const g = new BufferGeometry()
        const points = geometry.getAttribute("position").clone()
        g.setAttribute("position", points)
        if (geometry.index) g.setIndex(geometry.index.clone())
        else g.setIndex(Array.from({ length: points.count }, (_, i) => i))
        if (geometry.attributes.normal) g.setAttribute("normal", geometry.attributes.normal.clone())
        else g.computeVertexNormals()
        const colors = new Float32BufferAttribute(new Float32Array(points.count * 3), 3)
        const { r, g: green, b } = material.color
        for (let i = 0; i < points.count; i++) colors.setXYZ(i, r, green, b)
        g.setAttribute("color", colors)
        return g.applyMatrix4(matrix)
      })
      const geometry = mergeGeometries(geometries)
      if (!geometry) continue
      const material = parts[0]!.material.clone()
      material.color.set(0xffffff)
      material.vertexColors = true
      parent.remove(...parts)
      parent.add(new Mesh(geometry, material))
    }
  }
  visit(root)
}
