import test from 'node:test';import assert from 'node:assert/strict';import {forgedCarbon,boxProject,packRoughMetal} from './studio-material-data.js';
test('forged carbon deterministic, opaque, varied and distinct data channels',()=>{const a=forgedCarbon(32),b=forgedCarbon(32),d=forgedCarbon(32,'data');assert.deepEqual(a,b);assert.equal(a.length,4096);assert.ok(new Set(a.filter((_,i)=>i%4===0)).size>10);assert.equal(a[3],255);assert.notDeepEqual(a,d);});
test('box mapping uses millimetre scale and preserves vertex normals',()=>{const p=[0,0,0,1,0,0,0,1,0],n=[0,0,1,0,0,1,0,0,1];const q=boxProject(p,[0,1,2],n,100);assert.deepEqual([...q.uv],[0,0,10,0,0,10]);assert.deepEqual([...q.normals],n);assert.throws(()=>boxProject(p,[0,1,2],n,0));});

test('roughness packing keeps green and does not alter cached input',()=>{const source=new Uint8Array([1,75,0,255,2,99,0,255]);assert.deepEqual([...packRoughMetal(source)],[1,75,255,255,2,99,255,255]);assert.equal(source[2],0);});
