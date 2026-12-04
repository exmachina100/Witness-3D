// Periodic central differences; red channel is the existing Witness height map.
export function heightToNormal(rgba,size,strength=1){
  if(!Number.isInteger(size)||size<2||rgba.length!==size*size*4||!Number.isFinite(strength)||strength<0)throw new RangeError('invalid height map');
  const out=new Uint8Array(rgba.length);
  const h=(x,y)=>rgba[4*(((y+size)%size)*size+(x+size)%size)]/255;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const dx=(h(x+1,y)-h(x-1,y))*strength,dy=(h(x,y+1)-h(x,y-1))*strength;
    const n=Math.hypot(dx,dy,1),i=4*(y*size+x);
    out[i]=Math.round(127.5*(1-dx/n));out[i+1]=Math.round(127.5*(1-dy/n));out[i+2]=Math.round(127.5*(1+1/n));out[i+3]=255;
  }return out;
}
