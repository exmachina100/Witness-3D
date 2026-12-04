# Witness Studio — Claude handoff (2026-12-04)

Branch: `experiment/witness-studio-render`. Base: `39de5199e87d45dcfb23fd3a83ab9cb49598c87b` (main, Dec 2). Do not merge into main or interrupt Plasticity parity development. Keep this branch opt-in and additive; sync main into it only after checking parity regressions. Do not change kernel, tool registry, selection, undo, native document schema, or existing material presets for this experiment.

## Verified baseline
Rust/OCCT + Tauri desktop, shared Three.js r185.1 frontend. App.js uses WebGLRenderer, custom onBeforeCompile shaders, PMREM, HDR/EXR environment loading, EffectComposer and GTAOPass (already implemented — don't duplicate AO). shading.js has 77 documented presets, 10 categories; materialTextures.js generates seeded textures; materialSwatch.js renders previews. Maps: color, roughness, bump, box mapped in mm; clearcoat, sheen, iridescence, transmission, IOR, thickness, density. No normal-map slot or anisotropy in inspected schema. Forged carbon currently uses concrete texture. GLB export exists; use existing material semantics, not a second library.

## Phase 0 — isolated prototype
This branch includes a standalone browser studio lab, not integrated into the CAD application. Run from web/ after npm ci: npx serve . then open /studio-lab/. It uses existing preset data and procedural pixel generation with conventional UVs for visual smoke tests, NOT the production box shader. No new runtime dependencies or changes to existing app. No claim of Threepipe/path tracer integration yet.

## Next passes (Claude)
1. Run baseline npm test in web; npm run build in apps/desktop; cargo test --release where OCCT build prerequisites exist. Capture baseline failures separately. Run lab on Windows WebView2 and browser, capture screenshots and GPU timings. 
2. Inspect Threepipe package peer dependencies, license, actual render-manager/plugin APIs at pinned version; confirm compatibility with three 0.185.1 and custom shader hooks. Never downgrade main's Three.js or install globally. Prototype in isolated lab; prefer additive native Three.js passes if framework conflicts. Keep existing GTAO.
3. Evaluate Three GPU Path Tracer independently, verify material support and adapter requirements, especially UV baking, alpha cutouts, bump-to-normal, millimetre thickness, glass, clearcoat, sheen, iridescence. Test pinned versions; do not present fake rendering.
4. Extract narrow render adapter only after proof: shared scene/camera, incremental mesh updates, preserve face assignment, picking and overlays, orthographic camera, clipping, resize, disposal and context loss. Studio flag off by default. Existing rendering remains fallback. No per-frame CAD export.
5. Add native studio lighting presets, shadow floor, reflection quality, tone mapping, camera controls; test transparent geometry and alpha masked shadows. Optional path trace only when idle, reset accumulation on edits/camera/material/light changes.
6. Material fidelity: normal maps, anisotropy, dedicated forged carbon, automotive layered paint and absorption/emission only with backward-compatible schema and export tests; defer schema changes to explicit review.
7. Gate merge on unchanged Plasticity workflow tests, UI screenshots, geometry editing and selection parity, .w3d round trip, material export, performance on dense automotive CAD. Test existing modeling mode with studio disabled and after toggling it off. No main merge without user approval.

## Acceptance matrix
Enclosure, mirror housing, handle, live extrude/fillet, selection, undo/redo, zebra/curvature, orthographic/perspective, material library all categories, procedural cutouts, GLB/3MF, desktop and web. Aim 60 FPS model, 30–60 FPS studio on named hardware; actual measurements required. Compare screenshots for candy red, pearl white, brushed aluminium, nappa leather, tinted glass, grille mesh.

## References
- https://github.com/repalash/threepipe
- https://github.com/gkjohnson/three-gpu-pathtracer
- https://github.com/mrdoob/three.js
- docs/materials-plan.md, docs/plasticity-parity.md, docs/roadmap-status.md

## Status
Repository inspection and isolated lab authored via GitHub connector; no local build, browser run, GPU benchmark or CI verification performed. Treat lab as untested prototype, not production feature. Record subsequent test commands, outputs, dependency pins and commit hashes here.

## Pass 04–05: dependency findings and native studio rig
Upstream manifests inspected 2026-12-04: Threepipe 0.7.0 requires npm:three-modded@0.168.10008 (Apache-2.0); GPU Path Tracer upstream 0.0.30 requires three >=0.187.0 and three-mesh-bvh >=0.10.0 (MIT). Neither is a direct match to Witness 0.185.1. These are upstream source versions, not confirmed npm releases. Do not force peer dependencies or downgrade. Prefer native Three.js studio passes; evaluate an older compatible path tracer release separately. Lab adds procedural reflection rigs, environment rotation and curved sample geometry; these are diagnostic controls, not actual area light shadow simulation. Browser/GPU tests still pending. Tag enumeration through connector was blocked; resolve published versions with npm view in local environment.

## Pass 06–07: pinned WebGPU path tracer candidate
Inspected tagged package manifests v0.0.24–v0.0.29. v0.0.27 declares three >=0.185.0, three-mesh-bvh >=0.9.15, xatlas-web ^0.1.0. v0.0.28+ requires r187. Selected v0.0.27 for isolated nested package (not production). Its tagged README and src/webgpu/API.md document WebGPUPathTracer, setScene/renderSample/updateCamera/reset/pause/dispose. It needs native WebGPU, and synchronously builds BVHs. Keep off the modeling hot path. Run from web/studio-lab/pathtrace: npm install (generate lockfile after resolving peer dependencies), npm run build, npm run dev. Verify actual npm availability first; no install or GPU execution has occurred. Lab uses real RectAreaLights, existing presets, UV color/roughness/cutout maps, omits bump pending conversion to tangent-space normal; no production shader parity. Confirm atlas handling, light sampling, glass and clearcoat on hardware. If Vite blocks imports outside the nested root, configure explicit fs allow for web and dedupe three. Do not promote dependencies or claim successful runtime until tested. 

## Pass 08–09: Studio UI and material normals
Added three-column dark workspace, category/search, geometry, physical light rigs and intensity, floor visibility, FOV/home, exposure, quality, pause/restart, sample readback and PNG export attempt. Added periodic height-to-normal conversion and Node tests. Vite config permits parent web source imports and dedupes Three. All remain standalone. PNG readback, sample readback, normal orientation, visible-floor capture and actual GPU UI behavior require runtime validation. No npm install, browser tests or CI run performed. Run `node --test web/studio-lab/normal-map.test.js` from repo root, then nested npm install/build/dev. Do not integrate into CAD until tested. Native Studio WebGL is still separate; real-time SSR/SSGI, exact box mapping, anisotropy and full scene bridge remain open.

## Pass 10: real-time Studio UI and model import
WebGL lab now shares dark three-column CSS, searchable materials, studio presets, camera, exposure, floor, resolution, PNG export, and selectable native GTAO or SSR pass (exclusive to avoid SSR re-render overwriting AO). Uses r185 upstream pass APIs. Adds local self-contained GLB import as a safe first bridge from existing Witness GLB export, normalizes imported display size, preserves baked glTF materials, and can return to sample. No live CAD connection yet. Pathtrace remains separate Vite app. Test GLB texture/units, clipping, shadow quality, alpha and postprocess fallbacks. All code unexecuted on GPU. No production changes.

## Pass 11: shared preview build, GLB path tracer and CI
Canonical command is now `cd web/studio-lab && npm install && npm run dev`; both / and /pathtrace/ share one Vite app, with a two-entry production build and common stylesheet. Older nested pathtrace package/config superseded and removed. Added path-traced GLB import with baked materials, sample return, and floor add/remove; model transfer is not live. Branch-only GitHub Actions workflow runs normal conversion tests, syntax checks, installs isolated pinned packages, builds both pages and uploads a preview artifact. No GPU tests or production integration. Local git network is unavailable; check Actions run for install/build evidence. Normalize model display dimensions only; physical thickness after scaling requires validation. No merge to main.
