import {newMaterial} from '../src/app/shading.js';
import {procKind,procPixels,PROC_HOLES} from '../src/app/materialTextures.js';
import {heightToNormal} from './normal-map.js';
import {scanOf,scanGain} from '../src/app/scans.js';
import {forgedCarbon,packRoughMetal} from './studio-material-data.js';
export function materialFor(THREE,preset,overrides={}, {bakedUV=false}={}){
 const p=newMaterial(1,{...preset,...overrides});
 const brushed=/BRUSHED/.test(p.name), carbon=p.name==='FORGED CARBON';
 const mat=new THREE.MeshPhysicalMaterial({color:p.color,metalness:p.metalness,roughness:p.roughness,ior:p.ior,opacity:p.opacity,transparent:p.opacity<1,depthWrite:p.opacity>=1,clearcoat:p.clearcoat,clearcoatRoughness:p.clearcoatRoughness,sheen:p.sheen,sheenColor:p.sheenColor,sheenRoughness:p.sheenRoughness,iridescence:p.iridescence,transmission:p.transmission,thickness:p.thickness/1000,side:THREE.DoubleSide,anisotropy:brushed?.7:0});
 const maps=[];
 // A scanned surface (scans.js): its colour, normal and ARM (AO, roughness, metalness) pictures.
 const sc=p.scanSet??scanOf(p.scan);
 if(sc){
  const load=(url,color)=>{const t=new THREE.TextureLoader().load(url);t.colorSpace=color?THREE.SRGBColorSpace:THREE.NoColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.setScalar(bakedUV?1:Math.min(80,100/p.textureScale));maps.push(t);return t;};
  mat.color.multiplyScalar(scanGain(sc));mat.map=load(sc.color,true);mat.normalMap=load(sc.normal,false);mat.normalScale.setScalar(p.normalStrength??1);
  mat.roughnessMap=mat.metalnessMap=mat.aoMap=load(sc.arm,false);
  if(sc.holes){mat.alphaTest=0.5;mat.side=THREE.DoubleSide;}
  return {mat,maps};
 }
 for(const [field,slot,role] of [['texture','map','color'],['roughnessTexture','roughnessMap','data'],['bumpTexture','normalMap','data']]){
  const spec=procKind(p[field]);if(!spec&&!carbon){if(p[field]&&/^data:image\//.test(p[field])){const tex=new THREE.TextureLoader().load(p[field]);tex.colorSpace=role==='color'?THREE.SRGBColorSpace:THREE.NoColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.setScalar(bakedUV?1:Math.max(1,Math.min(80,100/p.textureScale)));if(slot==='normalMap'){mat.bumpMap=tex;mat.bumpScale=p.bumpStrength*.01;}else mat[slot]=tex;maps.push(tex);}continue;}
  const pixels=carbon?forgedCarbon(256,role):procPixels(spec.kind,{size:256,seed:spec.seed,role});
  const rgba=slot==='normalMap'?heightToNormal(pixels,256,p.bumpStrength):slot==='roughnessMap'?packRoughMetal(pixels):pixels;
  // Canvas-backed maps are valid drawImage sources for all GLTFExporter texture paths.
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d');ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba),256,256),0,0);
  const tex=new THREE.CanvasTexture(canvas);tex.flipY=false;
  tex.colorSpace=role==='color'?THREE.SRGBColorSpace:THREE.NoColorSpace;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.setScalar(bakedUV?1:Math.max(1,Math.min(80,100/p.textureScale)));
  tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.needsUpdate=true;
  mat[slot]=tex;if(slot==='roughnessMap')mat.metalnessMap=tex;maps.push(tex);if(slot==='map'&&PROC_HOLES.has(spec?.kind))mat.alphaTest=.5;
 }
 return {mat,maps};
}
export function disposeMaterial(bundle){bundle?.mat.dispose();bundle?.maps.forEach(t=>t.dispose());}
/**
 * The editor's values put straight onto a material that `materialFor` made, with no new maps or
 * geometry: what a slider shows while it is being dragged.
 */
export function tuneMaterial(THREE,mat,preset,overrides={}){
 const p=newMaterial(1,{...preset,...overrides}),sc=p.scanSet??scanOf(p.scan);
 mat.color.set(p.color);if(sc)mat.color.multiplyScalar(scanGain(sc));
 mat.roughness=p.roughness;mat.metalness=p.metalness;mat.clearcoat=p.clearcoat;
 // Turning transmission or clearcoat on from zero changes the shader, so it is rebuilt then.
 if((mat.transmission>0)!==(p.transmission>0))mat.needsUpdate=true;
 mat.transmission=p.transmission;
 return mat;
}
