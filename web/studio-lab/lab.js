import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { connectDesktop } from './live-link.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MATERIAL_LIBRARY, newMaterial } from '../src/app/shading.js';
import { procPixels, procKind, PROC_HOLES } from '../src/app/materialTextures.js';

const $=id=>document.getElementById(id);
const status = $('status');
try {
  const canvas = document.querySelector('#view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer:true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x25272d);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(3.8, 2.3, 5);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  let environment;
  function studioRig() {
    const mode = document.querySelector('#rig').value;
    const room = new RoomEnvironment();
    if (mode !== 'neutral') {
      const panels = mode === 'strip' ? [[0,4,1,6,.55],[0,2,-4,5,.4]] : [[-3,3,2,3,2],[3,2,-2,2,3]];
      for (const [x,y,z,w,h] of panels) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(w,h), new THREE.MeshBasicMaterial({color:new THREE.Color(4,4,4),side:THREE.DoubleSide}));
        panel.position.set(x,y,z); panel.lookAt(0,1,0); room.add(panel);
      }
    }
    const next=pmrem.fromScene(room);
    room.dispose();
    environment?.dispose(); environment=next; scene.environment=next.texture;
  }
  studioRig();
  document.querySelector('#rig').onchange=studioRig;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(100,100), new THREE.MeshStandardMaterial({color:0x55575c, roughness:.45}));
  floor.rotation.x = -Math.PI/2;
  floor.receiveShadow = true;
  scene.add(floor);
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position.set(3,6,4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024,1024);
  scene.add(key);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1,96,64));
  document.querySelector('#shape').onchange = e => {
    const next = e.target.value === 'torus' ? new THREE.TorusKnotGeometry(.68,.26,180,32) : new THREE.SphereGeometry(1,96,64);
    mesh.geometry.dispose(); mesh.geometry=next;
  };
  mesh.position.y = 1.02;
  mesh.castShadow = true;
  scene.add(mesh);
  const select = document.querySelector('#material');
  for(const cat of new Set(MATERIAL_LIBRARY.map(p=>p.category))) $('category').add(new Option(cat,cat));
  function filter(){const old=select.value,q=$('search').value.toLowerCase(),cat=$('category').value;select.replaceChildren();MATERIAL_LIBRARY.forEach((p,i)=>{if((!cat||cat===p.category)&&p.name.toLowerCase().includes(q))select.add(new Option(p.category+' / '+p.name,String(i)));});if([...select.options].some(o=>o.value===old))select.value=old;else if(select.options.length)select.selectedIndex=0;}
  filter();$('search').oninput=filter;$('category').onchange=filter;
  let textures = [];
  function apply() {
    const p = newMaterial(1, MATERIAL_LIBRARY[Number(select.value)]);
    mesh.material?.dispose();
    textures.forEach(t=>t.dispose());
    textures = [];
    const mat = new THREE.MeshPhysicalMaterial({
      color:p.color, metalness:p.metalness, roughness:p.roughness, ior:p.ior,
      opacity:p.opacity, transparent:p.opacity<1, clearcoat:p.clearcoat,
      clearcoatRoughness:p.clearcoatRoughness, sheen:p.sheen,
      sheenColor:p.sheenColor, sheenRoughness:p.sheenRoughness,
      iridescence:p.iridescence, transmission:p.transmission, thickness:p.thickness/1000,
      side:THREE.DoubleSide
    });
    // Diagnostic UV approximation: the production app uses millimetre box mapping.
    for(const [field,slot,role] of [['texture','map','color'],['roughnessTexture','roughnessMap','data'],['bumpTexture','bumpMap','data']]){
      const spec=procKind(p[field]);
      if(!spec) continue;
      const {kind,seed}=spec;
      const pixels=procPixels(kind,{size:256,seed,role});
      const tex=new THREE.DataTexture(pixels,256,256);
      tex.colorSpace=role==='color'?THREE.SRGBColorSpace:THREE.NoColorSpace;
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      tex.repeat.setScalar(Math.max(1,Math.min(80,100/p.textureScale)));
      tex.magFilter=THREE.LinearFilter;
      tex.minFilter=THREE.LinearFilter;
      tex.needsUpdate=true;
      mat[slot]=tex;
      textures.push(tex);
      if(slot==='map' && PROC_HOLES.has(kind)) mat.alphaTest=.5;
    }
    mat.bumpScale=p.bumpStrength*.01;
    mesh.material=mat;
    status.textContent=p.name+' | diagnostic UV mapping, not production parity | WebGL baseline';
  }
  select.onchange=()=>{try{apply()}catch(e){status.textContent=String(e)}};
  apply();
  let imported=null,serial=0,composer=null,effect='none';
  function disposeModel(o){const geometries=new Set(),materials=new Set(),maps=new Set();o.traverse(n=>{if(n.geometry)geometries.add(n.geometry);for(const m of (Array.isArray(n.material)?n.material:[n.material]))if(m){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)maps.add(v);}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());maps.forEach(t=>t.dispose());}
  function removeModel(){if(imported){scene.remove(imported);disposeModel(imported);imported=null;}mesh.visible=true;}
  let link=null,liveRoot=null,liveBodies=new Map(),fitted=false;
  function stopLink(){link?.close();link=null;for(const item of liveBodies.values()){item.mesh.geometry.dispose();item.mesh.material.dispose();}liveBodies.clear();if(liveRoot)scene.remove(liveRoot);liveRoot=null;fitted=false;$('connect').textContent='Connect desktop';}
  function syncBodies(bodies){
    const seen=new Set();
    for(const b of bodies){seen.add(b.id);let item=liveBodies.get(b.id);if(!item||item.revision!==b.revision){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(b.positions,3));g.setIndex(new THREE.BufferAttribute(b.indices,1));if(b.normals)g.setAttribute('normal',new THREE.BufferAttribute(b.normals,3));else g.computeVertexNormals();if(item){item.mesh.geometry.dispose();item.mesh.geometry=g;item.revision=b.revision;}else{const obj=new THREE.Mesh(g,new THREE.MeshPhysicalMaterial({color:0xaeb3bb,roughness:.35,metalness:.2,side:THREE.DoubleSide}));obj.castShadow=obj.receiveShadow=true;liveRoot.add(obj);item={mesh:obj,revision:b.revision};liveBodies.set(b.id,item);}}item.mesh.name=b.name;item.mesh.visible=!b.hidden;}
    for(const [id,item] of liveBodies)if(!seen.has(id)){liveRoot.remove(item.mesh);item.mesh.geometry.dispose();item.mesh.material.dispose();liveBodies.delete(id);}
    if(!fitted&&liveBodies.size){const box=new THREE.Box3().setFromObject(liveRoot),size=box.getSize(new THREE.Vector3()),max=Math.max(size.x,size.y,size.z);if(max>0&&Number.isFinite(max)){const center=box.getCenter(new THREE.Vector3());liveRoot.scale.setScalar(2/max);liveRoot.position.set(-center.x*2/max,-box.min.y*2/max+.02,-center.z*2/max);fitted=true;}}
    status.textContent='Live desktop geometry · '+liveBodies.size+' bodies · clay preview (bridge does not transmit materials)';
  }
  $('connect').onclick=()=>{if(link){stopLink();mesh.visible=true;status.textContent='Desktop link stopped';return;}try{serial++;removeModel();mesh.visible=false;liveRoot=new THREE.Group();scene.add(liveRoot);link=connectDesktop({port:Number($('port').value),onSnapshot:syncBodies,onStatus:s=>{status.textContent=s;}});$('connect').textContent='Disconnect';}catch(e){stopLink();mesh.visible=true;status.textContent=String(e);}};
  $('sample').onclick=()=>{serial++;stopLink();removeModel();status.textContent='Sample mode';};
  $('model').onchange=async e=>{const file=e.target.files[0];if(!file)return;const token=++serial;stopLink();try{const gltf=await new GLTFLoader().parseAsync(await file.arrayBuffer(),'');if(token!==serial){disposeModel(gltf.scene);return;}const model=gltf.scene;const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),max=Math.max(size.x,size.y,size.z);if(!Number.isFinite(max)||max<=0){disposeModel(model);throw Error('Empty model');}removeModel();const center=bounds.getCenter(new THREE.Vector3());const wrapper=new THREE.Group();wrapper.add(model);model.position.sub(center);wrapper.scale.setScalar(2/max);wrapper.position.y=size.y/max+.02;wrapper.traverse(n=>{if(n.isMesh){n.castShadow=true;n.receiveShadow=true;}});scene.add(wrapper);imported=wrapper;mesh.visible=false;status.textContent='Imported GLB: '+file.name+' | baked material preview';}catch(err){status.textContent='GLB import failed: '+String(err);}finally{e.target.value='';}};
  function clearComposer(){if(composer){composer.passes.forEach(p=>p.dispose?.());composer.dispose();composer=null;}}
  function setEffect(){clearComposer();effect=$('effect').value;if(effect==='none')return;composer=new EffectComposer(renderer);if(effect==='ssr'){const pass=new SSRPass({renderer,scene,camera,width:canvas.width,height:canvas.height});pass.maxDistance=8;pass.thickness=.03;composer.addPass(pass);}else{composer.addPass(new RenderPass(scene,camera));const pass=new GTAOPass(scene,camera,canvas.width,canvas.height);pass.updateGtaoMaterial({radius:.2,thickness:.2,distanceFallOff:.5});composer.addPass(pass);}composer.addPass(new OutputPass());composer.setSize(canvas.clientWidth,canvas.clientHeight);}
  $('effect').onchange=()=>{try{setEffect()}catch(e){clearComposer();$('effect').value='none';status.textContent='Effect unavailable: '+String(e);}};
  $('home').onclick=()=>{camera.position.set(3.8,2.3,5);controls.target.set(0,1,0);controls.update();};
  $('fov').oninput=()=>{camera.fov=Number($('fov').value);camera.updateProjectionMatrix();};
  $('floor').onchange=()=>{floor.visible=$('floor').checked;};
  $('quality').onchange=()=>{renderer.setPixelRatio(Math.min(devicePixelRatio,Number($('quality').value)));renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);if(composer){composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(canvas.clientWidth,canvas.clientHeight);}};
  $('save').onclick=()=>canvas.toBlob(blob=>{if(!blob){status.textContent='PNG unavailable';return;}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='witness-studio.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');
  function frame(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w && h && (renderer.domElement.width!==Math.round(w*renderer.getPixelRatio()) || renderer.domElement.height!==Math.round(h*renderer.getPixelRatio()))){
      renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix(); composer?.setSize(w,h);
    }
    renderer.toneMappingExposure=Number(document.querySelector('#exposure').value);
    controls.autoRotate=document.querySelector('#rotate').checked;
    scene.environmentRotation.y=Number(document.querySelector('#rotation').value)*Math.PI/180;
    controls.update();
    try{if(composer)composer.render();else renderer.render(scene,camera);}catch(e){clearComposer();$('effect').value='none';status.textContent='Effect fallback: '+String(e);renderer.render(scene,camera);}
  }
  renderer.setAnimationLoop(frame);
  window.addEventListener('pagehide',()=>{stopLink();renderer.setAnimationLoop(null);},{once:true});
} catch(e){status.textContent='Studio lab unavailable: '+String(e);console.error(e);}
