// Witness Studio · Render: progressive path tracing of the sample or a model sent from the CAD view.
// The WebGL path tracer runs by default: it works wherever WebGL2 does. The WebGPU one (?tracer=webgpu)
// is faster where it runs, but some GPUs refuse its scene buffers (createBuffer "too large"); when it
// fails, Render says why and carries on with the WebGL one instead of leaving a black view.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mountSwatches } from '../studio-swatches.js';
import { takeScene } from '../scene-transfer.js';
import { MATERIAL_LIBRARY } from '../../src/app/shading.js';
import { materialFor } from '../studio-material.js';
import { frameObject } from '../frame.js';
import { bodyPicking } from '../studio-pick.js';
import { mountActions } from '../studio-buttons.js';
import { dressStudioPanels } from '../studio-panels.js';
import { GL_OPTIONS } from '../../src/app/gpu.js';
mountActions();
dressStudioPanels();
import { fillBackgroundSelect, fillPresetSelect, gradientTexture, lightingScene, presetId } from '../../src/app/lighting.js';

const status = document.querySelector('#status');
const $ = id => document.getElementById(id);
const say = text => { status.textContent = text; };
let canvas = document.querySelector('#view');
const QUALITY = { fast: [0.5, 32, 4], high: [0.75, 128, 8], ultra: [1, 512, 12] };

/** The renderer and path tracer, behind one small interface for both kinds. */
async function backend(gpu) {
  if (gpu) {
    if (!navigator.gpu || !await navigator.gpu.requestAdapter()) throw Error('no WebGPU adapter in this browser');
    const THREE = await import('three/webgpu');
    const { WebGPUPathTracer } = await import('three-gpu-pathtracer/webgpu');
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
    await renderer.init();
    if (!renderer.backend.isWebGPUBackend) throw Error('the native WebGPU backend is needed');
    const tracer = new WebGPUPathTracer(renderer);
    return {
      THREE, renderer, tracer, kind: 'WebGPU',
      quality([scale, max, bounces]) { tracer.renderScale = scale; tracer.maxSamples = max; tracer.maxBounces = bounces; tracer.reset(); },
      get max() { return tracer.maxSamples; },
      samples: () => tracer.getSampleCountsAsync().then(c => Math.floor(c.min)),
      step() { tracer.renderSample(); },
      pause(v) { tracer.pause = v; },
    };
  }
  const THREE = await import('three');
  const { WebGLPathTracer } = await import('three-gpu-pathtracer/src/core/WebGLPathTracer.js');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, ...GL_OPTIONS });
  const tracer = new WebGLPathTracer(renderer);
  tracer.tiles.set(2, 2);
  tracer.minSamples = 1;
  tracer.renderDelay = 0;
  tracer.fadeDuration = 0;
  let max = 128, paused = false;
  return {
    THREE, renderer, tracer, kind: 'WebGL',
    quality([scale, m, bounces]) { tracer.renderScale = scale; max = m; tracer.bounces = bounces; tracer.reset(); },
    get max() { return max; },
    samples: () => Promise.resolve(Math.floor(tracer.samples)),
    step() { tracer.pausePathTracing = paused || tracer.samples >= max; tracer.renderSample(); },
    pause(v) { paused = v; },
  };
}

// Built once: the library list and its swatches don't depend on the renderer.
const select = $('material');
for (const cat of new Set(MATERIAL_LIBRARY.map(p => p.category))) $('category').add(new Option(cat, cat));
function filter() {
  const old = select.value, q = $('search').value.toLowerCase(), cat = $('category').value;
  select.replaceChildren();
  MATERIAL_LIBRARY.forEach((p, i) => { if ((!cat || cat === p.category) && p.name.toLowerCase().includes(q)) select.add(new Option(`${p.category} / ${p.name}`, String(i))); });
  if ([...select.options].some(o => o.value === old)) select.value = old;
  else if (select.options.length) select.selectedIndex = 0;
  if (select.options.length && select.value !== old) select.onchange?.();
}
filter();
const updateTiles = mountSwatches(select, $('swatches'));
updateTiles();
$('search').oninput = () => { filter(); updateTiles(true); };
$('category').onchange = () => { filter(); updateTiles(true); };

let stop = () => {};

async function start(gpu) {
  const b = await backend(gpu);
  const { THREE, renderer, tracer } = b;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x35373d);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 1000);
  camera.position.set(3.8, 2.3, 5);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1, 0);
  controls.update();
  // A wide floor, so its far edge stays beyond the horizon.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.5 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const lights = [];
  for (const [x, y, z, w, h, power] of [[-3, 4, 2, 4, 2, 7], [2, 3, -3, 5, 0.65, 12], [3, 3, 3, 2, 3, 4]]) {
    const light = new THREE.RectAreaLight(0xffffff, power, w, h);
    light.position.set(x, y, z);
    light.lookAt(0, 1, 0);
    scene.add(light);
    lights.push(light);
  }
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64));
  mesh.position.y = 1.02;
  scene.add(mesh);
  let textures = [], imported = null, importSerial = 0;
  const makeMaterial = () => materialFor(THREE, MATERIAL_LIBRARY[Number(select.value)]);
  const first = makeMaterial();
  mesh.material.dispose();
  mesh.material = first.mat;
  textures = first.maps;
  function resize() {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    tracer.updateCamera();
  }
  resize();
  b.quality(QUALITY[$('quality').value] ?? QUALITY.high);
  tracer.setScene(scene, camera);
  const frame = () => { frameObject(THREE, camera, controls, imported ?? mesh); tracer.updateCamera(); };
  controls.addEventListener('change', () => tracer.updateCamera());
  addEventListener('resize', resize);
  // Click a body then a swatch, or drag a swatch onto a body, as in Model and Studio.
  let picked = null;
  const parts = () => { const out = []; imported?.traverse(o => { if (o.isMesh) out.push(o); }); return out; };
  const cadBody = name => { try { return parent !== window ? parent.__w3d?.studioState?.()?.find(r => r.name === name) ?? null : null; } catch { return null; } };
  function giveTo(part) {
    const preset = MATERIAL_LIBRARY[Number(select.value)];
    const next = materialFor(THREE, preset, {}, { bakedUV: !!part.geometry.attributes.uv });
    const old = part.material;
    part.material = next.mat;
    tracer.setScene(scene, camera);
    if (!parts().some(o => o.material === old)) old.dispose?.();
    const body = cadBody(part.name);
    let also = '';
    if (body) { try { parent.__w3d.setBodyMaterial(body.master, Number(select.value), null); also = ' · also its material in Model'; } catch (e) { also = ` · Model unchanged: ${e.message ?? e}`; } }
    say(`${preset.name} on ${part.name || 'the picked body'}${also}`);
  }
  bodyPicking(THREE, { area: canvas.parentElement, canvas: () => canvas, camera: () => camera, meshes: () => imported ? parts() : [mesh],
    onPick: m => { if (!imported) return; picked = m; say(m ? `${m.name || 'Body'} picked · click a material to give it, or drag one onto any body` : 'No body picked'); },
    onDrop: (m, library) => { if (!m) { say('Drop the material on a body'); return; } if (imported) picked = m; select.value = String(library); select.onchange(); updateTiles(); } });
  select.style.display = 'none';
  select.onchange = () => {
    if (imported) { if (picked && imported.getObjectById(picked.id)) { try { giveTo(picked); } catch (e) { say(`Material update failed: ${e}`); } } else say('Click a body in the view (or drag the material onto it) to give it a material; each body keeps its own'); return; }
    try {
      const next = makeMaterial(), old = mesh.material, oldTextures = textures;
      mesh.material = next.mat;
      textures = next.maps;
      tracer.setScene(scene, camera);
      old.dispose();
      oldTextures.forEach(t => t.dispose());
      say(`Path tracing ${MATERIAL_LIBRARY[Number(select.value)].name} · ${b.kind}`);
    } catch (e) { say(`Material update failed: ${e}`); }
  };
  const safe = fn => () => { try { fn(); } catch (e) { say(String(e)); } };
  $('shape').onchange = safe(() => {
    if (imported) return;
    const old = mesh.geometry;
    mesh.geometry = $('shape').value === 'torus' ? new THREE.TorusKnotGeometry(0.68, 0.26, 180, 32) : new THREE.SphereGeometry(1, 96, 64);
    tracer.setScene(scene, camera);
    old.dispose();
  });
  function disposeImported(model) {
    const g = new Set(), m = new Set(), t = new Set();
    model.traverse(n => { if (n.geometry) g.add(n.geometry); for (const a of [].concat(n.material ?? [])) { m.add(a); for (const v of Object.values(a)) if (v?.isTexture) t.add(v); } });
    g.forEach(a => a.dispose()); m.forEach(a => a.dispose()); t.forEach(a => a.dispose());
  }
  /** A model scaled to about 2 m across, standing on the floor. */
  function place(model) {
    const bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3()), max = Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(max) || max <= 0) throw Error('Empty model');
    const wrapper = new THREE.Group();
    wrapper.add(model);
    model.position.sub(bounds.getCenter(new THREE.Vector3()));
    wrapper.scale.setScalar(2 / max);
    wrapper.position.y = size.y / max + 0.02;
    return wrapper;
  }
  function show(wrapper) {
    const old = imported;
    if (old) scene.remove(old);
    scene.remove(mesh);
    scene.add(wrapper);
    imported = wrapper;
    tracer.setScene(scene, camera);
    if (old) disposeImported(old);
    $('shape').disabled = true;
    updateTiles();
  }
  async function receiveScene() {
    const key = new URLSearchParams(location.search).get('scene');
    if (!key) return;
    const data = await takeScene(key);
    if (!data) throw Error('Studio scene missing or expired');
    const { scene: model } = await new GLTFLoader().parseAsync(data.glb, '');
    // A model sent from Studio was already placed there; one straight from the CAD view is placed here.
    show(data.camera ? model : place(model));
    if (data.camera) {
      camera.position.fromArray(data.camera.position);
      controls.target.fromArray(data.camera.target);
      camera.fov = data.camera.fov;
      camera.updateProjectionMatrix();
      controls.update();
      $('fov').value = camera.fov;
      tracer.updateCamera();
    } else frame();
    if (data.rig) { $('rig').value = presetId(data.rig); rig(); }
    if (Number.isFinite(data.exposure)) { $('exposure').value = data.exposure; renderer.toneMappingExposure = data.exposure; tracer.reset(); }
    if (data.floor === false) { $('floor').checked = false; scene.remove(floor); tracer.setScene(scene, camera); }
    history.replaceState(null, '', location.pathname);
    say(`Studio scene transferred · baked geometry and materials · ${b.kind} path tracer`);
  }
  $('model').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    const token = ++importSerial;
    try {
      const { scene: model } = await new GLTFLoader().parseAsync(await file.arrayBuffer(), '');
      if (token !== importSerial) { disposeImported(model); return; }
      show(place(model));
      frame();
      say(`Path tracing imported GLB: ${file.name} · baked materials`);
    } catch (err) { say(`GLB import failed: ${err}`); } finally { e.target.value = ''; }
  };
  $('sample').onclick = safe(() => {
    importSerial++;
    const old = imported;
    if (old) { scene.remove(old); imported = null; }
    scene.add(mesh);
    tracer.setScene(scene, camera);
    if (old) disposeImported(old);
    $('shape').disabled = false;
    updateTiles();
    say('Material sample mode');
  });
  // The rig: the shared lighting preset as the environment (WebGL tracer; the WebGPU one keeps the
  // area lights alone), plus area lights shaped for the three rigs Render started with.
  const plainBg = scene.background;
  let gradientBg = null, envTarget = null;
  fillPresetSelect($('rig'));
  fillBackgroundSelect($('bg'));
  function rig() {
    const mode = presetId($('rig').value), k = Number($('intensity').value);
    const shaped = { strip: [[6, 0.5, 10], [5, 0.35, 12], [2, 2, 3]], studio: [[3, 3, 4], [3, 3, 4], [3, 3, 4]], softbox: [[4, 2, 7], [5, 0.65, 12], [2, 3, 4]] }[mode];
    lights.forEach((l, i) => {
      const p = shaped?.[i] ?? [1, 1, 0];
      [l.width, l.height] = p;
      l.intensity = p[2] * k;
    });
    if (b.kind === 'WebGL') {
      envTarget?.dispose();
      envTarget = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      new THREE.CubeCamera(0.05, 100, envTarget).update(renderer, lightingScene(mode));
      scene.environment = envTarget.texture;
      scene.environmentIntensity = shaped ? 0.35 * k : k;
    }
    background();
    tracer.updateLights();
  }
  function background() {
    const mode = $('bg').value;
    scene.background = mode === 'gradient' ? (gradientBg = gradientTexture($('bg-top').value, $('bg-bottom').value, gradientBg)) : mode === 'environment' && scene.environment ? scene.environment : plainBg;
    scene.backgroundBlurriness = mode === 'environment' ? Number($('bg-blur').value) : 0;
    for (const el of document.querySelectorAll('[data-bg-for]')) el.hidden = el.dataset.bgFor !== mode;
    tracer.updateEnvironment?.();
    tracer.reset?.();
  }
  for (const id of ['bg', 'bg-top', 'bg-bottom', 'bg-blur']) $(id).oninput = $(id).onchange = safe(background);
  safe(rig)();
  $('rig').onchange = safe(rig);
  $('intensity').oninput = safe(rig);
  $('exposure').oninput = () => { renderer.toneMappingExposure = Number($('exposure').value); tracer.reset(); };
  $('floor').onchange = safe(() => { if ($('floor').checked) scene.add(floor); else scene.remove(floor); tracer.setScene(scene, camera); });
  $('fov').oninput = () => { camera.fov = Number($('fov').value); camera.updateProjectionMatrix(); tracer.updateCamera(); };
  $('home').onclick = () => { camera.position.set(3.8, 2.3, 5); controls.target.set(0, 1, 0); controls.update(); frame(); };
  $('quality').onchange = () => b.quality(QUALITY[$('quality').value]);
  $('save').onclick = () => {
    try {
      canvas.toBlob(blob => {
        if (!blob) { say('PNG readback unavailable'); return; }
        const url = URL.createObjectURL(blob);
        Object.assign(document.createElement('a'), { href: url, download: 'witness-studio.png' }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch (e) { say(`PNG export failed: ${e}`); }
  };
  $('reset').onclick = () => tracer.reset();
  $('pause').onchange = e => b.pause(e.target.checked);
  say(`${b.kind} path tracing · diagnostic UV mapping; generated normals`);
  try { await receiveScene(); } catch (e) { say(`Studio scene transfer failed: ${e}`); }
  let reading = false, last = 0;
  stop = () => {
    renderer.setAnimationLoop(null);
    controls.dispose();
    removeEventListener('resize', resize);
    try { tracer.dispose(); } catch {}
    renderer.dispose();
  };
  renderer.setAnimationLoop(() => {
    try {
      b.step();
      if (!reading && performance.now() - last > 500) {
        reading = true;
        last = performance.now();
        b.samples().then(n => { $('samples').textContent = `Samples: ${n} / ${b.max} · ${b.kind}`; }).catch(() => {}).finally(() => { reading = false; });
      }
    } catch (e) { failed(gpu, e); }
  });
}

/** Path tracing stopped: say why, and on WebGPU carry on with the WebGL tracer on a fresh canvas. */
async function failed(gpu, e) {
  console.error(e);
  stop();
  if (!gpu) { say(`Path tracing stopped: ${e.message ?? e}. Try the Fast quality, or the Studio tab.`); return; }
  const fresh = canvas.cloneNode(false);
  canvas.replaceWith(fresh);
  canvas = fresh;
  try { await start(false); say(`WebGPU path tracing failed (${e.message ?? e}); using the WebGL path tracer instead`); }
  catch (err) { say(`Path tracing unavailable: ${err.message ?? err}`); }
}

const wantGPU = new URLSearchParams(location.search).get('tracer') === 'webgpu';
try { await start(wantGPU); } catch (e) { await failed(wantGPU, e); }
window.addEventListener('pagehide', () => stop(), { once: true });
