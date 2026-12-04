// Read-only client for Witness desktop's existing localhost mesh protocol.
export function decodeSnapshot(packet){
 if(packet?.type!=='meshes'||packet.partial||!Array.isArray(packet.objects))throw Error('Expected complete Witness mesh snapshot');
 const ids=new Set();
 return packet.objects.map(b=>{
  if(!Number.isSafeInteger(b.id)||ids.has(b.id)||!Array.isArray(b.positions)||b.positions.length%3||!Array.isArray(b.indices)||b.indices.length%3)throw Error('Malformed body');
  ids.add(b.id);
  const n=b.positions.length/3;
  if(!b.positions.every(Number.isFinite)||!b.indices.every(i=>Number.isSafeInteger(i)&&i>=0&&i<n))throw Error('Malformed vertices or indices');
  function convert(v,scale){const a=new Float32Array(v.length);for(let i=0;i<v.length;i+=3){a[i]=v[i]*scale;a[i+1]=v[i+2]*scale;a[i+2]=-v[i+1]*scale;}return a;}
  const normals=Array.isArray(b.normals)&&b.normals.length===b.positions.length&&b.normals.every(Number.isFinite)?convert(b.normals,1):null;
  return {id:b.id,name:String(b.name??b.id),revision:b.revision,hidden:!!b.hidden,positions:convert(b.positions,.001),indices:Uint32Array.from(b.indices),normals};
 });
}
export function connectDesktop({port=8981,onSnapshot,onStatus}){
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
 const ws=new WebSocket('ws://127.0.0.1:'+port);
 let ready=false;
 ws.onopen=()=>onStatus('Connected; awaiting protocol handshake');
 ws.onmessage=e=>{try{const p=JSON.parse(e.data);if(p.type==='hello'){if(p.app!=='Witness 3D'||p.version!==1||p.units!=='mm'||p.up!=='z')throw Error('Unsupported desktop protocol');ready=true;ws.send(JSON.stringify({type:'live',on:true}));}else if(p.type==='meshes'&&ready&&!p.partial)onSnapshot(decodeSnapshot(p));else if(p.type==='error')onStatus(String(p.message));}catch(err){onStatus(String(err));}};
 ws.onerror=()=>onStatus('Local connection failed — check desktop Network preferences');
 ws.onclose=()=>onStatus('Desktop link disconnected');
 return {close:()=>{if(ws.readyState===WebSocket.OPEN&&ready)ws.send(JSON.stringify({type:'live',on:false}));ws.close();}};
}
