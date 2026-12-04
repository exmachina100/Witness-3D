import * as THREE from 'three/webgpu';
import { WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MATERIAL_LIBRARY, newMaterial } from '../../src/app/shading.js';
import { heightToNormal } from '../normal-map.js';
import { procPixels, procKind, PROC_HOLES } from '../../src/app/materialTextures.js';

const status=document.querySelector('#status');
const canvas=document.querySelector('#view');
let renderer, tracer, controls, mesh;
try {
  if (!navigator.gpu || !await navigator.gpu.requestAdapter()) throw Error('WebGPU adapter unavailable; use the separate WebGL studio lab.');
  renderer=new THREE.WebGPURenderer({canvas,antialias:false});
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(1);
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) throw Error('Native WebGPU backend required.');
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(0x35373d);
  const camera=new THREE.PerspectiveCamera(38,1,.1,100);
  camera.position.set(3.8,2.3,5);
  controls=new OrbitControls(camera,canvas);
  controls.target.set(0,1,0); controls.update();
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(20,20),new THREE.MeshStandardMaterial({color:0x777777,roughness:.5}));
  floor.rotation.x=-Math.PI/2; scene.add(floor);
  const lights=[];
  for(const [x,y,z,w,h,power] of [[-3,4,2,4,2,7],[2,3,-3,5,.65,12],[3,3,3,2,3,4]]){
    const light=new THREE.RectAreaLight(0xffffff,power,w,h);
    light.position.set(x,y,z); light.lookAt(0,1,0); scene.add(light);lights.push(light);
  }
  mesh=new THREE.Mesh(new THREE.SphereGeometry(1,96,64));
  mesh.position.y=1.02; scene.add(mesh);
  const select=document.querySelector('#material');
  const $=id=>document.getElementById(id);
  for(const cat of new Set(MATERIAL_LIBRARY.map(p=>p.category))) $('category').add(new Option(cat,cat));
  function filter(){
    const old=select.value, q=$('search').value.toLowerCase(),cat=$('category').value;
    select.replaceChildren();
    MATERIAL_LIBRARY.forEach((p,i)=>{if((!cat||cat===p.category)&&p.name.toLowerCase().includes(q))select.add(new Option(p.category+' / '+p.name,String(i)));});
    if([...select.options].some(o=>o.value===old))select.value=old;
    else if(select.options.length)select.selectedIndex=0;
    if(select.options.length&&select.value!==old&&tracer&&!imported)select.onchange();
  }
  filter();$('search').oninput=filter;$('category').onchange=filter;
  let textures=[], imported=null, importSerial=0;
  function makeMaterial(){
    const p=newMaterial(1,MATERIAL_LIBRARY[Number(select.value)]);
    const mat=new THREE.MeshPhysicalMaterial({color:p.color,metalness:p.metalness,roughness:p.roughness,ior:p.ior,opacity:p.opacity,transparent:p.opacity<1,clearcoat:p.clearcoat,clearcoatRoughness:p.clearcoatRoughness,sheen:p.sheen,sheenColor:p.sheenColor,sheenRoughness:p.sheenRoughness,iridescence:p.iridescence,transmission:p.transmission,thickness:p.thickness/1000,side:THREE.DoubleSide});
    const maps=[];
    for(const [field,slot,role] of [['texture','map','color'],['roughnessTexture','roughnessMap','data'],['bumpTexture','normalMap','data']]){
      const spec=procKind(p[field]); if(!spec) continue;
      const pixels=procPixels(spec.kind,{size:256,seed:spec.seed,role});
      const tex=new THREE.DataTexture(slot==='normalMap'?heightToNormal(pixels,256,p.bumpStrength):pixels,256,256);
      tex.colorSpace=role==='color'?THREE.SRGBColorSpace:THREE.NoColorSpace;
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping; tex.repeat.setScalar(Math.max(1,Math.min(80,100/p.textureScale)));
      tex.magFilter=tex.minFilter=THREE.LinearFilter; tex.needsUpdate=true;
      mat[slot]=tex; maps.push(tex);
      if(slot==='map'&&PROC_HOLES.has(spec.kind))mat.alphaTest=.5;
    }
    return {mat,maps};
  }
  const first=makeMaterial(); mesh.material.dispose();mesh.material=first.mat;textures=first.maps;
  function resize(){
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
    tracer?.updateCamera();
  }
  resize();
  tracer=new WebGPUPathTracer(renderer);
  tracer.maxBounces=8;tracer.maxSamples=128;tracer.renderScale=.75;
  tracer.setScene(scene,camera);
  controls.addEventListener('change',()=>tracer.updateCamera());
  window.addEventListener('resize',resize);
  select.onchange=()=>{
    try{
      const next=makeMaterial(),old=mesh.material,oldTextures=textures;
      mesh.material=next.mat;textures=next.maps;
      tracer.setScene(scene,camera);
      old.dispose();oldTextures.forEach(t=>t.dispose());
      status.textContent='Path tracing '+MATERIAL_LIBRARY[Number(select.value)].name+' | UV approximation; generated normal map';
    }catch(e){renderer.setAnimationLoop(null);status.textContent='Material update failed: '+String(e);}
  };
  function safe(fn){return ()=>{try{fn()}catch(e){status.textContent=String(e);}}}
  $('shape').onchange=safe(()=>{if(imported) return;const old=mesh.geometry;mesh.geometry=$('shape').value==='torus'?new THREE.TorusKnotGeometry(.68,.26,180,32):new THREE.SphereGeometry(1,96,64);tracer.setScene(scene,camera);old.dispose();});
  function disposeImported(model){const g=new Set(),m=new Set(),t=new Set();model.traverse(n=>{if(n.geometry)g.add(n.geometry);for(const a of (Array.isArray(n.material)?n.material:[n.material]))if(a){m.add(a);for(const v of Object.values(a))if(v?.isTexture)t.add(v);}});g.forEach(a=>a.dispose());m.forEach(a=>a.dispose());t.forEach(a=>a.dispose());}
  $('model').onchange=async e=>{const file=e.target.files[0];if(!file)return;const token=++importSerial;try{const {scene:model}=await new GLTFLoader().parseAsync(await file.arrayBuffer(),'');if(token!==importSerial){disposeImported(model);return;}const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),max=Math.max(size.x,size.y,size.z);if(!Number.isFinite(max)||max<=0){disposeImported(model);throw Error('Empty model');}const wrapper=new THREE.Group();wrapper.add(model);model.position.sub(bounds.getCenter(new THREE.Vector3()));wrapper.scale.setScalar(2/max);wrapper.position.y=size.y/max+.02;const old=imported;if(old)scene.remove(old);scene.remove(mesh);scene.add(wrapper);imported=wrapper;tracer.setScene(scene,camera);if(old)disposeImported(old);select.disabled=true;$('shape').disabled=true;status.textContent='Path tracing imported GLB: '+file.name+' | baked materials';}catch(err){status.textContent='GLB import failed: '+String(err);}finally{e.target.value='';}};
  $('sample').onclick=safe(()=>{importSerial++;const old=imported;if(old){scene.remove(old);imported=null;}scene.add(mesh);tracer.setScene(scene,camera);if(old)disposeImported(old);select.disabled=false;$('shape').disabled=false;status.textContent='Material sample mode';});
  function rig(){const mode=$('rig').value,k=Number($('intensity').value);lights.forEach((l,i)=>{const p=mode==='strip'?[[6,.5,10],[5,.35,12],[2,2,3]]:mode==='neutral'?[[3,3,4],[3,3,4],[3,3,4]]:[[4,2,7],[5,.65,12],[2,3,4]];[l.width,l.height]=p[i];l.intensity=p[i][2]*k;});tracer.updateLights();}
  $('rig').onchange=safe(rig);$('intensity').oninput=safe(rig);
  $('exposure').oninput=()=>{renderer.toneMappingExposure=Number($('exposure').value);tracer.reset();};
  $('floor').onchange=safe(()=>{if($('floor').checked)scene.add(floor);else scene.remove(floor);tracer.setScene(scene,camera);});
  $('fov').oninput=()=>{camera.fov=Number($('fov').value);camera.updateProjectionMatrix();tracer.updateCamera();};
  $('home').onclick=()=>{camera.position.set(3.8,2.3,5);controls.target.set(0,1,0);controls.update();tracer.updateCamera();};
  $('quality').onchange=()=>{const q={fast:[.5,32,4],high:[.75,128,8],ultra:[1,512,12]}[$('quality').value];[tracer.renderScale,tracer.maxSamples,tracer.maxBounces]=q;tracer.reset();};
  $('save').onclick=()=>{try{canvas.toBlob(blob=>{if(!blob){status.textContent='PNG readback unavailable';return;}const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='witness-studio.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');}catch(e){status.textContent='PNG export failed: '+String(e);}};
  let reading=false,last=0;
  document.querySelector('#reset').onclick=()=>tracer.reset();
  document.querySelector('#pause').onchange=e=>{tracer.pause=e.target.checked;};
  status.textContent='WebGPU path tracing initialized | diagnostic UV mapping; generated normals';
  renderer.setAnimationLoop(()=>{try{tracer.renderSample();if(!reading&&performance.now()-last>1500){reading=true;last=performance.now();tracer.getSampleCountsAsync().then(c=>{$('samples').textContent='Samples: '+Math.floor(c.min)+' / '+tracer.maxSamples;}).catch(()=>{}).finally(()=>{reading=false;});}}catch(e){renderer.setAnimationLoop(null);status.textContent='Path tracing stopped: '+String(e);}});
  window.addEventListener('pagehide',()=>{renderer.setAnimationLoop(null);tracer.dispose();controls.dispose();renderer.dispose();},{once:true});
}catch(e){renderer?.setAnimationLoop(null);tracer?.dispose();renderer?.dispose();status.textContent='Path trace lab unavailable: '+String(e);console.error(e);}
