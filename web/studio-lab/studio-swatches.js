import {swatchOf} from '../src/app/materialSwatch.js';
import {MATERIAL_LIBRARY,newMaterial} from '../src/app/shading.js';
import {makeDraggable} from './studio-pick.js';
// Render only a small visible page, serially, using the existing Witness swatch renderer.
export function mountSwatches(select,root){
 let page=0,serial=0;
 const grid=document.createElement('div');grid.className='mats-grid';
 const nav=document.createElement('div');nav.className='material-pages';
 const prev=document.createElement('button'),next=document.createElement('button'),label=document.createElement('span');prev.textContent='‹';next.textContent='›';prev.setAttribute('aria-label','Previous materials');next.setAttribute('aria-label','Next materials');nav.append(prev,label,next);root.append(grid,nav);
 function update(reset=false){if(reset)page=0;const options=[...select.options],count=Math.max(1,Math.ceil(options.length/8));page=Math.min(page,count-1);const token=++serial;grid.replaceChildren();label.textContent=(page+1)+' / '+count;prev.disabled=page===0;next.disabled=page>=count-1;
  const work=[];for(const o of options.slice(page*8,page*8+8)){const p=MATERIAL_LIBRARY[Number(o.value)];if(!p)continue;const b=document.createElement('button');b.className='mat-tile';b.setAttribute('aria-pressed',String(o.value===select.value));b.disabled=select.disabled;const img=document.createElement('span');img.className='sw';img.style.backgroundColor=p.color;const name=document.createElement('span');name.className='nm';name.textContent=p.name;b.append(img,name);b.title='Click to give the picked body '+p.name+', or drag it onto a body'+(p.measured?' · measured values: '+p.measured+' (physicallybased.info)':'');makeDraggable(b,o.value);b.onclick=()=>{select.value=o.value;select.dispatchEvent(new Event('change'));update();};grid.append(b);work.push([img,p]);}
  (async()=>{for(const [img,p] of work){if(token!==serial)return;try{const src=await swatchOf(newMaterial(1,p));if(token===serial){img.style.backgroundImage='url("'+src+'")';img.style.backgroundColor='transparent';}}catch{img.title='Color fallback: swatch renderer unavailable';}}})();
 }
 prev.onclick=()=>{page--;update()};next.onclick=()=>{page++;update()};select.addEventListener('change',()=>update());return update;
}
