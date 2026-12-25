# WebGL and Three.js

Use the dependency-free `templates/webgl.html` for a runnable WebGL starter. It creates its own geometry and shader program, paints deterministically, and captures the same canvas the renderer owns.

- Set `canvasId` explicitly. The recorder may pass a null 2D context; use your stored WebGL renderer/context.
- Match the canvas drawing-buffer dimensions to the contract. Set `gl.viewport` every frame after the recorder may have resized the canvas.
- Use `preserveDrawingBuffer: true` for capture robustness. Paint/clear every frame.
- Derive all transforms from absolute `t`, not incremental rotation or wall clocks.
- Detect context/shader/program failures and throw actionable errors.
- Use preview and exported-frame checks; source-only tests cannot establish WebView GPU support or rendering speed.

## If Three.js is needed

Three.js is **not bundled by this skill**. Do not reference a nonexistent `three.min.js` or assume a global `THREE`. Use an explicitly available library and inline it into the finished document, within tool HTML-size limits. If unavailable, prefer native canvas/WebGL or explain what additional dependency is needed.

Keep names distinct: `sceneCanvas` is an HTML canvas; `world` must be a `THREE.Scene`. Create a real mesh/material, add it to `world`, construct a camera with `width / height` aspect, and call `renderer.render(world, camera)`. Configure the renderer with `{ canvas: sceneCanvas, preserveDrawingBuffer: true }` and `setSize(width, height, false)`.

Do not paste placeholder syntax like `<your geometry>` into executable JavaScript. Never add an independent animation loop. If using shots, each shot must paint its complete frame; shared geometry/helpers affect cache invalidation.
