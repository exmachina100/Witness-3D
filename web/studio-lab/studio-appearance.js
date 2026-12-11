import {readPrefs,themeAttrs} from '../src/app/prefs.js';
export function syncAppearance(){
 let raw=null;try{raw=JSON.parse(localStorage.getItem('w3d-prefs'));}catch{}
 const look=readPrefs(raw).appearance,root=document.documentElement;
 const t=themeAttrs(look.theme);root.dataset.theme=t.theme;if(t.tone)root.dataset.tone=t.tone;else delete root.dataset.tone;root.dataset.layout=look.layout??'classic';
 for(const [k,v] of Object.entries({accent:look.accent,raised:look.neutral,supporting:look.supporting,measure:look.measurement,space:String(look.spacing??1)}))if(v!=null)root.style.setProperty('--'+k,v);
 // In an embedded workspace the live CAD root is authoritative, including an unsaved preference.
 try{if(parent!==window){const source=parent.document.documentElement,style=getComputedStyle(parent.document.querySelector('.w3d')??source);root.dataset.theme=source.dataset.theme??look.theme;if(source.dataset.tone)root.dataset.tone=source.dataset.tone;else delete root.dataset.tone;if(source.dataset.layout)root.dataset.layout=source.dataset.layout;for(const k of ['accent','raised','supporting','measure','space','font-data','font-brand','font-ui']){const value=style.getPropertyValue('--'+k).trim();if(value)root.style.setProperty('--'+k,value);}}}catch{}
}
syncAppearance();window.addEventListener('storage',e=>{if(e.key==='w3d-prefs')syncAppearance();});window.addEventListener('focus',syncAppearance);
try{if(parent!==window)new MutationObserver(syncAppearance).observe(parent.document.documentElement,{attributes:true,attributeFilter:['style','data-theme','data-tone','data-layout']});}catch{}

for(const button of document.querySelectorAll('[data-workspace-href]'))button.onclick=()=>{location.href=button.dataset.workspaceHref;};
// Inside the CAD app (a frame), its top bar switches workspaces; this page's own bar hides (studio.css).
try{if(parent!==window)document.documentElement.classList.add('embedded');}catch{}
