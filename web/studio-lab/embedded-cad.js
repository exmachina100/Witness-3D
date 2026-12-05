// Embedded CAD feed: read-only, direct same-origin access; no public WebSocket changes.
export function readEmbeddedCAD(){
 if(parent===window)return null;
 try{return parent.__w3d?.studioState?.()??null;}catch{return null;}
}
export function recordKey(record){
 return JSON.stringify([record.revision,record.matrix??null,record.material??null,record.name,record.positions.length,record.indices.length]);
}
export function validateRecord(record){
 if(typeof record.id!=='string'||!record.positions||!record.indices||record.positions.length%3||record.indices.length%3)throw Error('Invalid CAD record');
 const n=record.positions.length/3;
 if(!Array.from(record.positions).every(Number.isFinite)||!Array.from(record.indices).every(i=>Number.isInteger(i)&&i>=0&&i<n))throw Error('Invalid CAD mesh');
 return record;
}
