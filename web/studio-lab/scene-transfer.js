// Explicit one-way, same-origin session transfer. Nothing is sent to a server.
const DB='witness-studio-transfer-v1',STORE='scene';
function open(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function transaction(mode,fn){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,mode);let value;const req=fn(tx.objectStore(STORE));req.onsuccess=()=>{value=req.result;};tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
export async function sendScene(data){const key=crypto.randomUUID();await transaction('readwrite',s=>s.put({...data,created:Date.now()},key));return key;}
export async function takeScene(key){if(!/^[\da-f-]{36}$/i.test(key??''))return null;const result=await transaction('readonly',s=>s.get(key));if(result)await transaction('readwrite',s=>s.delete(key));return result&&Date.now()-result.created<30*60*1000?result:null;}
