import * as THREE from 'three/webgpu';
import { WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MATERIAL_LIBRARY, newMaterial } from '../../src/app/shading.js';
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
  for(const [x,y,z,w,h,power] of [[-3,4,2,4,2,7],[2,3,-3,5,.65,12],[3,3,3,2,3,4]]){
    const light=new THREE.RectAreaLight(0xffffff,power,w,h);
    light.position.set(x,y,z); light.lookAt(0,1,0); scene.add(light);
  }
  mesh=new THREE.Mesh(new THREE.SphereGeometry(1,96,64));
  mesh.position.y=1.02; scene.add(mesh);
  const select=document.querySelector('#material');
  MATERIAL_LIBRARY.forEach((p,i)=>select.add(new Option(p.category+' / '+p.name,String(i))));
  let textures=[];
  function makeMaterial(){
    const p=newMaterial(1,MATERIAL_LIBRARY[Number(select.value)]);
    const mat=new THREE.MeshPhysicalMaterial({color:p.color,metalness:p.metalness,roughness:p.roughness,ior:p.ior,opacity:p.opacity,transparent:p.opacity<1,clearcoat:p.clearcoat,clearcoatRoughness:p.clearcoatRoughness,sheen:p.sheen,sheenColor:p.sheenColor,sheenRoughness:p.sheenRoughness,iridescence:p.iridescence,transmission:p.transmission,thickness:p.thickness/1000,side:THREE.DoubleSide});
    const maps=[];
    for(const [field,slot,role] of [['texture','map','color'],['roughnessTexture','roughnessMap','data']]){
      const spec=procKind(p[field]); if(!spec) continue;
      const tex=new THREE.DataTexture(procPixels(spec.kind,{size:256,seed:spec.seed,role}),256,256);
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
      status.textContent='Path tracing '+MATERIAL_LIBRARY[Number(select.value)].name+' | UV approximation; bump omitted';
    }catch(e){renderer.setAnimationLoop(null);status.textContent='Material update failed: '+String(e);}
  };
  document.querySelector('#reset').onclick=()=>tracer.reset();
  document.querySelector('#pause').onchange=e=>{tracer.pause=e.target.checked;};
  status.textContent='WebGPU path tracing initialized | diagnostic UV mapping; bump omitted';
  renderer.setAnimationLoop(()=>{try{tracer.renderSample()}catch(e){renderer.setAnimationLoop(null);status.textContent='Path tracing stopped: '+String(e);}});
  window.addEventListener('pagehide',()=>{renderer.setAnimationLoop(null);tracer.dispose();controls.dispose();renderer.dispose();},{once:true});
}catch(e){renderer?.setAnimationLoop(null);tracer?.dispose();renderer?.dispose();status.textContent='Path trace lab unavailable: '+String(e);console.error(e);}
