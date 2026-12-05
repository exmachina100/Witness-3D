// One way to give a body a material in every workspace, as Model's Materials tab does: drag a
// library swatch onto a body, or click a body and then a swatch. The drag carries the same data as
// Model's tiles ('application/x-w3d-material', {library}).
export const MATERIAL_DRAG='application/x-w3d-material';

/** A library swatch that can be dragged onto a body. */
export function makeDraggable(element,library){
 element.draggable=true;
 element.addEventListener('dragstart',e=>{e.dataTransfer.setData(MATERIAL_DRAG,JSON.stringify({library:Number(library)}));e.dataTransfer.effectAllowed='copy';});
}

/**
 * Click picking and swatch drops on the view. `area` takes the events (the view's section, so a
 * canvas swapped later still works); `canvas()` gives the canvas now; `meshes()` the bodies.
 * onPick(mesh|null) on a click that did not drag; onDrop(mesh|null, library) on a swatch drop.
 */
export function bodyPicking(THREE,{area,canvas,camera,meshes,onPick,onDrop}){
 const ray=new THREE.Raycaster(),down={x:0,y:0};
 const hitAt=(x,y)=>{const c=canvas(),r=c.getBoundingClientRect();if(!r.width||!r.height)return null;ray.setFromCamera(new THREE.Vector2((x-r.left)/r.width*2-1,-(y-r.top)/r.height*2+1),camera());return ray.intersectObjects(meshes().filter(m=>m.visible!==false),false)[0]?.object??null;};
 area.addEventListener('pointerdown',e=>{down.x=e.clientX;down.y=e.clientY;});
 area.addEventListener('click',e=>{if(e.target!==canvas()||Math.hypot(e.clientX-down.x,e.clientY-down.y)>4)return;onPick(hitAt(e.clientX,e.clientY));});
 area.addEventListener('dragover',e=>{if([...(e.dataTransfer?.types??[])].includes(MATERIAL_DRAG)){e.preventDefault();e.dataTransfer.dropEffect='copy';}});
 area.addEventListener('drop',e=>{const raw=e.dataTransfer?.getData(MATERIAL_DRAG);if(!raw)return;e.preventDefault();let what;try{what=JSON.parse(raw);}catch{return;}if(!Number.isInteger(what?.library))return;onDrop(hitAt(e.clientX,e.clientY),what.library);});
 return hitAt;
}
