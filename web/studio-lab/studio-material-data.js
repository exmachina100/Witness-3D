// Original, deterministic studio-only forged carbon approximation: overlapping oriented chips.
// Periodic cells ensure repeatable texture coordinates. Not a measured material.
export function forgedCarbon(size,role='color'){
 if(!Number.isInteger(size)||size<2||size>2048)throw RangeError('Invalid size');
 const out=new Uint8Array(size*size*4),cells=12;
 const hash=(x,y,k)=>{let n=Math.imul(x+17,374761393)^Math.imul(y+43,668265263)^Math.imul(k+1,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;};
 const wrap=x=>(x%cells+cells)%cells;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=x*cells/size,v=y*cells/size;let best=Infinity,grain=0,shade=0;
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
   const a=Math.floor(u)+i,b=Math.floor(v)+j,c=wrap(a),d=wrap(b);
   const dx=u-a-hash(c,d,0),dy=v-b-hash(c,d,1),angle=hash(c,d,2)*Math.PI*2;
   const s=dx*Math.cos(angle)+dy*Math.sin(angle),t=-dx*Math.sin(angle)+dy*Math.cos(angle);
   const dist=s*s*.65+t*t*3;if(dist<best){best=dist;grain=.5+.5*Math.sin(t*95);shade=hash(c,d,3);}
  }
  const k=(y*size+x)*4,value=Math.round(30+shade*75+grain*15);
  if(role==='color'){out[k]=value;out[k+1]=value;out[k+2]=Math.min(255,value+3);}else{out[k]=Math.round(110+grain*25);out[k+1]=Math.round(65+shade*80);}
  out[k+3]=255;
 }return out;
}
// Generate UVs from each triangle's dominant plane, with physical scale in millimetres.
// Input vertices are in metres; output is deindexed to avoid UV seams sharing vertices.
export function boxProject(positions,indices,normals,scaleMm){
 if(!Number.isFinite(scaleMm)||scaleMm<=0)throw RangeError('Invalid texture scale');
 const p=new Float32Array(indices.length*3),n=normals?new Float32Array(p.length):null,uv=new Float32Array(indices.length*2),s=1000/scaleMm;
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
  const x=positions[b]-positions[a],y=positions[b+1]-positions[a+1],z=positions[b+2]-positions[a+2],X=positions[c]-positions[a],Y=positions[c+1]-positions[a+1],Z=positions[c+2]-positions[a+2];
  const abs=[Math.abs(y*Z-z*Y),Math.abs(z*X-x*Z),Math.abs(x*Y-y*X)],axis=abs.indexOf(Math.max(...abs)),u=axis===0?2:0,v=axis===1?2:1;
  for(let j=0;j<3;j++){const q=indices[i+j]*3;for(let k=0;k<3;k++){p[(i+j)*3+k]=positions[q+k];if(n)n[(i+j)*3+k]=normals[q+k];}uv[(i+j)*2]=positions[q+u]*s;uv[(i+j)*2+1]=positions[q+v]*s;}
 }return {positions:p,normals:n,uv};
}

// glTF packs roughness in green and metalness in blue. White blue leaves the scalar metalness intact.
export function packRoughMetal(rgba){const out=new Uint8Array(rgba);for(let i=2;i<out.length;i+=4)out[i]=255;return out;}
