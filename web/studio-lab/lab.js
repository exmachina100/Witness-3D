import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MATERIAL_LIBRARY, newMaterial } from '../src/app/shading.js';
import { procPixels, procKind, PROC_HOLES } from '../src/app/materialTextures.js';

const status = document.querySelector('#status');
try {
  const canvas = document.querySelector('#view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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
  MATERIAL_LIBRARY.forEach((p,i)=>select.add(new Option(p.category+' / '+p.name,String(i))));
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
  function frame(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w && h && (renderer.domElement.width!==Math.round(w*renderer.getPixelRatio()) || renderer.domElement.height!==Math.round(h*renderer.getPixelRatio()))){
      renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
    }
    renderer.toneMappingExposure=Number(document.querySelector('#exposure').value);
    controls.autoRotate=document.querySelector('#rotate').checked;
    scene.environmentRotation.y=Number(document.querySelector('#rotation').value)*Math.PI/180;
    controls.update();
    renderer.render(scene,camera);
  }
  renderer.setAnimationLoop(frame);
} catch(e){status.textContent='Studio lab unavailable: '+String(e);console.error(e);}
