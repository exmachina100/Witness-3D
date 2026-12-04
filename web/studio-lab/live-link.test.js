import test from 'node:test';import assert from 'node:assert/strict';import {decodeSnapshot} from './live-link.js';
const body={id:1,revision:2,positions:[1000,2000,3000,0,0,0,1,1,1],indices:[0,1,2],normals:[0,0,1,0,0,1,0,0,1]};
test('desktop Z-up millimetres convert to Y-up metres',()=>{const [b]=decodeSnapshot({type:'meshes',objects:[body]});assert.deepEqual([...b.positions.slice(0,3)],[1,3,-2]);assert.equal(b.normals[1],1);assert.equal(b.revision,2);});
test('reject malformed and partial messages',()=>{assert.throws(()=>decodeSnapshot({type:'meshes',partial:true,objects:[body]}));assert.throws(()=>decodeSnapshot({type:'meshes',objects:[{...body,indices:[0,1,4]}]}));assert.throws(()=>decodeSnapshot({type:'meshes',objects:[body,body]}));});
