import * as THREE from 'three';
import { frameObject } from './frame.js';
import { fillBackgroundSelect, fillPresetSelect, gradientTexture, lightingScene } from '../src/app/lighting.js';
import { readEmbeddedCAD,recordKey,validateRecord } from './embedded-cad.js';
import { connectDesktop } from './live-link.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mountSwatches } from './studio-swatches.js';
import { sendScene,takeScene } from './scene-transfer.js';
import { bodyPicking } from './studio-pick.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MATERIAL_LIBRARY, newMaterial } from '../src/app/shading.js';
import { materialFor,disposeMaterial,tuneMaterial } from './studio-material.js';
import { boxProject } from './studio-material-data.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { HDR_ACCEPT, loadEnvironmentImage } from '../src/app/hdrImage.js';
import { mountInstruments } from './instruments.js';
import { mountActions, setAction } from './studio-buttons.js';
import { dressStudioPanels } from './studio-panels.js';
import { GL_OPTIONS } from '../src/app/gpu.js';
import { kelvinToHex, sunPosition } from './instrument-math.js';

const $=id=>document.getElementById(id);
const status = $('status');
mountActions();
dressStudioPanels();
try {
  const canvas = document.querySelector('#view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer:true, ...GL_OPTIONS });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x25272d);
  // The floor fades into the background, so its far edge never shows as a horizon line.
  scene.fog = new THREE.Fog(0x25272d, 14, 60);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(3.8, 2.3, 5);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  let environment;
  const plainBg = scene.background?.isColor ? scene.background : new THREE.Color(0x35373d);
  let gradientBg = null;
  function studioRig() {
    const room = lightingScene(document.querySelector('#rig').value);
    const next=pmrem.fromScene(room);
    room.dispose?.();
    environment?.dispose(); environment=next; scene.environment=next.texture;
    studioBackground();
  }
  function studioBackground() {
    const mode = $('bg')?.value ?? 'plain';
    scene.background = mode === 'gradient' ? (gradientBg = gradientTexture($('bg-top').value, $('bg-bottom').value, gradientBg)) : mode === 'environment' ? scene.environment : plainBg;
    scene.backgroundBlurriness = mode === 'environment' ? Number($('bg-blur').value) : 0;
    for (const el of document.querySelectorAll('[data-bg-for]')) el.hidden = el.dataset.bgFor !== mode;
  }
  fillPresetSelect(document.querySelector('#rig'));
  if ($('bg')) { fillBackgroundSelect($('bg')); for (const id of ['bg', 'bg-top', 'bg-bottom', 'bg-blur']) $(id).oninput = $(id).onchange = studioBackground; }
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
  // The key light from the panel (and the light ball): direction round and above the model, intensity, colour temperature.
  function keyLight(){key.position.set(...sunPosition(Number($('key-az').value),Number($('key-el').value),8));key.intensity=Number($('key-int').value);key.color.set(kelvinToHex(Number($('key-k').value)));}
  for(const id of ['key-az','key-el','key-int','key-k'])$(id).addEventListener('input',keyLight);
  keyLight();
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
  filter();const updateTiles=mountSwatches(select,$('swatches'));updateTiles();$('search').oninput=()=>{filter();if(select.options.length)syncEditor();updateTiles(true);};$('category').onchange=()=>{filter();if(select.options.length)syncEditor();updateTiles(true);};
  let sampleBundle=null;
  function preset(){return MATERIAL_LIBRARY[Number(select.value)]}
  const overrides=()=>({color:$('mat-color').value,roughness:Number($('mat-rough').value),metalness:Number($('mat-metal').value),clearcoat:Number($('mat-coat').value),transmission:Number($('mat-trans').value)});
  function editedOverrides(){const p=newMaterial(1,preset()),o=overrides(),out={};if(o.color.toLowerCase()!==String(p.color).toLowerCase())out.color=o.color;for(const k of ['roughness','metalness','clearcoat','transmission'])if(Math.abs(o[k]-(p[k]??0))>1e-6)out[k]=o[k];return Object.keys(out).length?out:null;}
  function syncEditor(){const p=newMaterial(1,preset());$('mat-color').value=p.color;$('mat-rough').value=p.roughness;$('mat-metal').value=p.metalness;$('mat-coat').value=p.clearcoat;$('mat-trans').value=p.transmission;}
  function apply(){if(!preset())return;const chosen=$('body').value,all=[...liveBodies.values()],items=(link||embedded)?(chosen?[liveBodies.get(embedded?chosen:Number(chosen))].filter(Boolean):all.length===1?all:[]):[];if((link||embedded)&&!items.length&&all.length){status.textContent='Click a body in the view (or choose it under Body) to give it '+preset().name+'; each body keeps its own material';return;}if(embedded)for(const item of items){const target=item.body?.master;if(target==null)continue;const edited=editedOverrides();try{parent.__w3d.setBodyMaterial(target,Number(select.value),edited);}catch(e){status.textContent='Could not set the CAD material: '+(e.message??e);return;}}if(items.length){for(const item of items){const q=boxProject(item.body.positions,item.body.indices,item.body.normals,preset().textureScale??100),g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(q.positions,3));g.setAttribute('uv',new THREE.BufferAttribute(q.uv,2));if(q.normals)g.setAttribute('normal',new THREE.BufferAttribute(q.normals,3));else g.computeVertexNormals();const next=materialFor(THREE,preset(),overrides(),{bakedUV:true});item.mesh.geometry.dispose();item.mesh.geometry=g;if(item.bundle)disposeMaterial(item.bundle);else item.mesh.material.dispose();item.mesh.material=next.mat;item.bundle=next;item.appearance={preset:preset(),overrides:overrides()};}status.textContent=preset().name+' on '+(items.length===1?items[0].mesh.name:items.length+' bodies')+(embedded?' · also its material in Model':' (Studio only)');return;}if(imported){let n=0;imported.traverse(o=>{if(!o.isMesh)return;const next=materialFor(THREE,preset(),overrides());o.material.dispose?.();o.material=next.mat;n++;});status.textContent=preset().name+' assigned to '+n+' imported mesh'+(n===1?'':'es');return;}if(link||embedded){status.textContent='No live bodies yet';return;}const next=materialFor(THREE,preset(),overrides());if(sampleBundle)disposeMaterial(sampleBundle);else mesh.material.dispose();mesh.material=next.mat;sampleBundle=next;status.textContent=preset().name+' | Studio material';}
  select.onchange=()=>{try{syncEditor();apply();instruments?.sync()}catch(e){status.textContent=String(e)}};
  $('apply-material').onclick=()=>{try{apply()}catch(e){status.textContent=String(e)}};
  let imported=null,serial=0,composer=null,effect='none';
  function disposeModel(o){const geometries=new Set(),materials=new Set(),maps=new Set();o.traverse(n=>{if(n.geometry)geometries.add(n.geometry);for(const m of (Array.isArray(n.material)?n.material:[n.material]))if(m){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)maps.add(v);}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());maps.forEach(t=>t.dispose());}
  function removeModel(){if(imported){scene.remove(imported);disposeModel(imported);imported=null;}mesh.visible=true;}
  let link=null,liveRoot=null,liveBodies=new Map(),fitted=false,embedded=false,embeddedTimer=null;
  function stopLink(){clearInterval(embeddedTimer);embeddedTimer=null;embedded=false;link?.close();link=null;for(const item of liveBodies.values()){item.mesh.geometry.dispose();if(item.bundle)disposeMaterial(item.bundle);else item.mesh.material.dispose();}liveBodies.clear();if(liveRoot)scene.remove(liveRoot);liveRoot=null;fitted=false;$('body').replaceChildren(new Option('Sample',''));setAction($('connect'),'connect');}
  function syncBodies(bodies){
    const seen=new Set();
    for(const b of bodies){seen.add(b.id);let item=liveBodies.get(b.id);if(!item||item.revision!==b.revision){const g=new THREE.BufferGeometry();if(item?.appearance){const q=boxProject(b.positions,b.indices,b.normals,item.appearance.preset.textureScale??100);g.setAttribute('position',new THREE.BufferAttribute(q.positions,3));g.setAttribute('uv',new THREE.BufferAttribute(q.uv,2));if(q.normals)g.setAttribute('normal',new THREE.BufferAttribute(q.normals,3));else g.computeVertexNormals();}else{g.setAttribute('position',new THREE.BufferAttribute(b.positions,3));g.setIndex(new THREE.BufferAttribute(b.indices,1));if(b.normals)g.setAttribute('normal',new THREE.BufferAttribute(b.normals,3));else g.computeVertexNormals();}if(item){item.mesh.geometry.dispose();item.mesh.geometry=g;item.revision=b.revision;}else{const obj=new THREE.Mesh(g,new THREE.MeshPhysicalMaterial({color:0xaeb3bb,roughness:.35,metalness:.2,side:THREE.DoubleSide}));obj.castShadow=obj.receiveShadow=true;liveRoot.add(obj);item={mesh:obj,revision:b.revision};liveBodies.set(b.id,item);}}item.body=b;item.mesh.name=b.name;item.mesh.visible=!b.hidden;}
    for(const [id,item] of liveBodies)if(!seen.has(id)){liveRoot.remove(item.mesh);item.mesh.geometry.dispose();if(item.bundle)disposeMaterial(item.bundle);else item.mesh.material.dispose();liveBodies.delete(id);}
    if(!fitted&&liveBodies.size){const box=new THREE.Box3().setFromObject(liveRoot),size=box.getSize(new THREE.Vector3()),max=Math.max(size.x,size.y,size.z);if(max>0&&Number.isFinite(max)){const center=box.getCenter(new THREE.Vector3());liveRoot.scale.setScalar(2/max);liveRoot.position.set(-center.x*2/max,-box.min.y*2/max+.02,-center.z*2/max);fitted=true;frameView();}}
    const old=$('body').value;$('body').replaceChildren(new Option('Select body',''));for(const [id,item] of liveBodies)$('body').add(new Option(item.mesh.name,String(id)));if([...$('body').options].some(o=>o.value===old))$('body').value=old;
    status.textContent='Live desktop geometry · '+liveBodies.size+' bodies · local material overrides (not CAD material sync)';
  }
  // Give a body a material as Model does: drag a swatch onto it, or click it and then a swatch
  // (a drag in the view still orbits).
  const idOf=m=>{for(const [k,item] of liveBodies)if(m&&item.mesh===m)return String(k);return '';};
  bodyPicking(THREE,{area:canvas.parentElement,canvas:()=>canvas,camera:()=>camera,meshes:()=>liveRoot?[...liveBodies.values()].map(i=>i.mesh):imported?collectMeshes(imported):[mesh],
   onPick:m=>{if(!liveRoot||!liveBodies.size)return;const id=idOf(m);$('body').value=id;markPicked();status.textContent=id?m.name+' picked · click a material to give it, or drag one onto any body':'No body picked';},
   onDrop:(m,library)=>{if(!m){status.textContent='Drop the material on a body';return;}if(liveRoot&&liveBodies.size){$('body').value=idOf(m);markPicked();}select.value=String(library);select.dispatchEvent(new Event('change'));}});
  function collectMeshes(root){const out=[];root.traverse(o=>{if(o.isMesh)out.push(o);});return out;}
  // The editor applies as a value is set (no Apply step); the swatches, search and category are the list.
  for(const id of ['mat-color','mat-rough','mat-metal','mat-coat','mat-trans'])$(id).addEventListener('change',()=>{try{apply()}catch(e){status.textContent=String(e)}});
  // While a slider moves, the bodies it would land on follow it at once (the values go straight
  // onto their materials); letting go applies it in full and writes it back to Model.
  function liveTargets(){if(link||embedded){const chosen=$('body').value,all=[...liveBodies.values()];return (chosen?[liveBodies.get(embedded?chosen:Number(chosen))].filter(Boolean):all.length===1?all:[]).map(i=>i.mesh.material);}if(imported)return collectMeshes(imported).map(o=>o.material);return sampleBundle?[mesh.material]:[];}
  function preview(){if(!preset())return;const targets=liveTargets();if(!targets.length){apply();return;}for(const m of targets)tuneMaterial(THREE,m,preset(),overrides());}
  for(const id of ['mat-color','mat-rough','mat-metal','mat-coat','mat-trans'])$(id).addEventListener('input',()=>{try{preview()}catch(e){status.textContent=String(e)}});
  select.style.display='none';$('apply-material').style.display='none';
  // Focus layout: the lens dial, light ball and material card (instruments.js) drive the panel's inputs.
  const instruments=mountInstruments(canvas.parentElement,$,{nameOf:()=>preset()?.name??'',picked:()=>liveRoot&&liveBodies.size?!!$('body').value:true});
  function markPicked(){instruments.sync();const id=$('body').value;for(const [k,item] of liveBodies){const on=String(k)===id&&!!id;const m=item.mesh.material;if(m?.emissive){m.emissive.set(on?0x331100:0x000000);}}}
  $('body').addEventListener('change',markPicked);
  let shownCount=-1;
  function syncEmbedded(){
    const records=readEmbeddedCAD();if(!records)return;
    const seen=new Set();let changed=false;
    for(const raw of records){
      const b=validateRecord(raw),id=b.id,key=recordKey(b);seen.add(id);
      let item=liveBodies.get(id);if(item?.key===key)continue;
      // CAD positions are y-up millimetres. Apply instance transform before physical UV mapping.
      const matrix=b.matrix?new THREE.Matrix4().fromArray(b.matrix):null,normalMatrix=matrix?new THREE.Matrix3().getNormalMatrix(matrix):null,v=new THREE.Vector3();
      const positions=new Float32Array(b.positions.length),normals=b.normals?.length===b.positions.length?new Float32Array(b.normals.length):null;
      for(let i=0;i<positions.length;i+=3){v.fromArray(b.positions,i);if(matrix)v.applyMatrix4(matrix);v.multiplyScalar(.001).toArray(positions,i);if(normals){v.fromArray(b.normals,i);if(normalMatrix)v.applyNormalMatrix(normalMatrix);v.toArray(normals,i);}}
      const indices=matrix&&matrix.determinant()<0?Uint32Array.from(b.indices,(_,i)=>b.indices[i-i%3+[0,2,1][i%3]]):Uint32Array.from(b.indices);
      const material=b.material??{name:'CAD clay',color:'#aeb3bb',roughness:.35,metalness:.2,textureScale:100};
      const q=boxProject(positions,indices,normals,material.textureScale??100);
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(q.positions,3));g.setAttribute('uv',new THREE.BufferAttribute(q.uv,2));if(q.normals)g.setAttribute('normal',new THREE.BufferAttribute(q.normals,3));else g.computeVertexNormals();
      const next=materialFor(THREE,material,{}, {bakedUV:true});
      if(item){item.mesh.geometry.dispose();disposeMaterial(item.bundle);item.mesh.geometry=g;item.mesh.material=next.mat;}
      else{const obj=new THREE.Mesh(g,next.mat);obj.castShadow=obj.receiveShadow=true;liveRoot.add(obj);item={mesh:obj};liveBodies.set(id,item);}
      item.key=key;item.bundle=next;item.body={positions,indices,normals,master:b.master};item.mesh.name=b.name;item.appearance=null;changed=true;
    }
    for(const [id,item] of liveBodies)if(!seen.has(id)){liveRoot.remove(item.mesh);item.mesh.geometry.dispose();disposeMaterial(item.bundle);liveBodies.delete(id);changed=true;}
    if(!changed)return;
    if(!fitted&&liveBodies.size){const box=new THREE.Box3().setFromObject(liveRoot),size=box.getSize(new THREE.Vector3()),max=Math.max(size.x,size.y,size.z);if(max>0){const center=box.getCenter(new THREE.Vector3());liveRoot.scale.setScalar(2/max);liveRoot.position.set(-center.x*2/max,-box.min.y*2/max+.02,-center.z*2/max);fitted=true;frameView();}}
    const old=$('body').value;$('body').replaceChildren(new Option('Select body',''));for(const [id,item] of liveBodies)$('body').add(new Option(item.mesh.name,id));if(seen.has(old))$('body').value=old;markPicked();
    if(liveBodies.size!==shownCount)status.textContent='Embedded CAD · '+liveBodies.size+' bodies, each with its own material · click a body, then a material';shownCount=liveBodies.size;
  }
  function startEmbedded(){if(!readEmbeddedCAD())return false;stopLink();removeModel();mesh.visible=false;liveRoot=new THREE.Group();scene.add(liveRoot);embedded=true;syncEmbedded();embeddedTimer=setInterval(()=>{try{syncEmbedded();}catch(e){status.textContent='CAD sync: '+String(e);}},1500);setAction($('connect'),'disconnect');return true;}
  $('connect').onclick=()=>{if(link||embedded){stopLink();mesh.visible=true;status.textContent='Desktop link stopped';return;}try{serial++;if(startEmbedded())return;removeModel();mesh.visible=false;liveRoot=new THREE.Group();scene.add(liveRoot);link=connectDesktop({port:Number($('port').value),onSnapshot:syncBodies,onStatus:s=>{status.textContent=s;}});setAction($('connect'),'disconnect');}catch(e){stopLink();mesh.visible=true;status.textContent=String(e);}};
  $('sample').onclick=()=>{serial++;stopLink();removeModel();status.textContent='Sample mode';};
  $('model').onchange=async e=>{const file=e.target.files[0];if(!file)return;const token=++serial;stopLink();try{const gltf=await new GLTFLoader().parseAsync(await file.arrayBuffer(),'');if(token!==serial){disposeModel(gltf.scene);return;}const model=gltf.scene;const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),max=Math.max(size.x,size.y,size.z);if(!Number.isFinite(max)||max<=0){disposeModel(model);throw Error('Empty model');}removeModel();const center=bounds.getCenter(new THREE.Vector3());const wrapper=new THREE.Group();wrapper.add(model);model.position.sub(center);wrapper.scale.setScalar(2/max);wrapper.position.y=size.y/max+.02;wrapper.traverse(n=>{if(n.isMesh){n.castShadow=true;n.receiveShadow=true;}});scene.add(wrapper);imported=wrapper;mesh.visible=false;frameView();status.textContent='Imported GLB: '+file.name+' | baked material preview';}catch(err){status.textContent='GLB import failed: '+String(err);}finally{e.target.value='';}};
  function clearComposer(){if(composer){composer.passes.forEach(p=>p.dispose?.());composer.dispose();composer=null;}}
  function setEffect(){clearComposer();effect=$('effect').value;if(effect==='none')return;composer=new EffectComposer(renderer);if(effect==='ssr'){const pass=new SSRPass({renderer,scene,camera,width:canvas.width,height:canvas.height});pass.maxDistance=8;pass.thickness=.03;composer.addPass(pass);}else{composer.addPass(new RenderPass(scene,camera));const pass=new GTAOPass(scene,camera,canvas.width,canvas.height);pass.updateGtaoMaterial({radius:.2,thickness:.2,distanceFallOff:.5});composer.addPass(pass);}composer.addPass(new OutputPass());composer.setSize(canvas.clientWidth,canvas.clientHeight);}
  $('effect').onchange=()=>{try{setEffect()}catch(e){clearComposer();$('effect').value='none';status.textContent='Effect unavailable: '+String(e);}};
  $('home').onclick=()=>{camera.position.set(3.8,2.3,5);controls.target.set(0,1,0);controls.update();frameView();};
  // The model shown (CAD, live link, import or the sample) framed with room around it.
  function frameView(){frameObject(THREE,camera,controls,imported??(liveRoot&&liveBodies.size?liveRoot:null)??mesh);}
  $('fov').oninput=()=>{camera.fov=Number($('fov').value);camera.updateProjectionMatrix();};
  $('floor').onchange=()=>{floor.visible=$('floor').checked;};
  $('quality').onchange=()=>{renderer.setPixelRatio(Math.min(devicePixelRatio,Number($('quality').value)));renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);if(composer){composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(canvas.clientWidth,canvas.clientHeight);}};
  $('send-render').onclick=async()=>{const button=$('send-render');button.disabled=true;try{const subject=imported??liveRoot??mesh;if(!subject)throw Error('Nothing to render');const glb=await new GLTFExporter().parseAsync(subject,{binary:true,onlyVisible:true});if(!(glb instanceof ArrayBuffer))throw Error('Binary export failed');const key=await sendScene({glb,camera:{position:camera.position.toArray(),target:controls.target.toArray(),fov:camera.fov},rig:$('rig').value,exposure:Number($('exposure').value),floor:floor.visible});location.href='./pathtrace/index.html?scene='+encodeURIComponent(key);}catch(err){status.textContent='Render transfer failed: '+String(err);console.error('Studio transfer',err);}finally{button.disabled=false;}};
  $('save').onclick=()=>canvas.toBlob(blob=>{if(!blob){status.textContent='PNG unavailable';return;}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='witness-studio.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');
  function frame(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w && h && (renderer.domElement.width!==Math.round(w*renderer.getPixelRatio()) || renderer.domElement.height!==Math.round(h*renderer.getPixelRatio()))){
      renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix(); composer?.setSize(w,h);
    }
    renderer.toneMappingExposure=Number(document.querySelector('#exposure').value);
    controls.autoRotate=document.querySelector('#rotate').checked;
    scene.environmentRotation.y=Number(document.querySelector('#rotation').value)*Math.PI/180;scene.backgroundRotation.y=scene.environmentRotation.y;
    controls.update();
    try{if(composer)composer.render();else renderer.render(scene,camera);}catch(e){clearComposer();$('effect').value='none';status.textContent='Effect fallback: '+String(e);renderer.render(scene,camera);}
  }
  syncEditor();apply();instruments.sync();
  $('hdri').accept=HDR_ACCEPT;$('hdri').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const tex=await loadEnvironmentImage(file,{HDRLoader,EXRLoader});tex.mapping=THREE.EquirectangularReflectionMapping;const next=pmrem.fromEquirectangular(tex);tex.dispose();environment?.dispose();environment=next;scene.environment=next.texture;studioBackground();status.textContent='HDRI: '+file.name;}catch(err){status.textContent='HDRI load failed: '+(err.message??err);}finally{e.target.value='';}};
  async function receiveCAD(){if(new URLSearchParams(location.search).get('embedded')==='1'&&startEmbedded()){const k=new URLSearchParams(location.search).get('scene');if(k)await takeScene(k);return;}const key=new URLSearchParams(location.search).get('scene');if(!key)return;const data=await takeScene(key);if(!data)throw Error('CAD snapshot missing or expired');const {scene:model}=await new GLTFLoader().parseAsync(data.glb,'');const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),max=Math.max(size.x,size.y,size.z);if(!(max>0))throw Error('Empty CAD snapshot');const wrapper=new THREE.Group();wrapper.add(model);model.position.sub(bounds.getCenter(new THREE.Vector3()));wrapper.scale.setScalar(2/max);wrapper.position.y=size.y/max+.02;wrapper.traverse(n=>{if(n.isMesh){n.castShadow=n.receiveShadow=true;}});scene.add(wrapper);imported=wrapper;mesh.visible=false;frameView();status.textContent='CAD snapshot · existing materials preserved';}
  receiveCAD().catch(e=>{status.textContent=String(e);});
  renderer.setAnimationLoop(frame);
  window.addEventListener('pagehide',()=>{stopLink();renderer.setAnimationLoop(null);},{once:true});
} catch(e){status.textContent='Studio lab unavailable: '+String(e);console.error(e);}
