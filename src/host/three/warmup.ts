import { InstancedBufferGeometry, InstancedMesh, Mesh } from "three"
import type { Camera, Scene, WebGLRenderer } from "three"

/** compileAsync links shaders but does not upload vertex buffers. Submit one
 * pixel of the actual scene before play, including the currently empty pools. */
export function warmBuffers(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const restore: Array<() => void> = []
  try {
    scene.traverse(node => {
      const { visible, frustumCulled } = node
      if (!visible || frustumCulled) {
        restore.push(() => { node.visible = visible; node.frustumCulled = frustumCulled })
        node.visible = true
        node.frustumCulled = false
      }
      if (node instanceof InstancedMesh && node.count === 0) {
        restore.push(() => { node.count = 0 })
        node.count = 1
      }
      if (node instanceof Mesh && node.geometry instanceof InstancedBufferGeometry && node.geometry.instanceCount === 0) {
        const geometry = node.geometry
        restore.push(() => { geometry.instanceCount = 0 })
        geometry.instanceCount = 1
      }
    })
    renderer.setScissor(0, 0, 1, 1)
    renderer.setScissorTest(true)
    renderer.render(scene, camera)
  } finally {
    renderer.setScissorTest(false)
    for (const reset of restore) reset()
  }
}

/** Queue a fence without synchronously reading pixels back to the CPU. */
export function uploadsComplete(gl: WebGL2RenderingContext): Promise<void> {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!fence) return Promise.resolve()
  gl.flush()
  return new Promise(resolve => {
    const poll = () => {
      if (!gl.isContextLost() && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
        requestAnimationFrame(poll)
        return
      }
      gl.deleteSync(fence)
      resolve()
    }
    requestAnimationFrame(poll)
  })
}
