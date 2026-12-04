import test from 'node:test';import assert from 'node:assert/strict';import {heightToNormal} from './normal-map.js';
test('flat height yields neutral normal',()=>{const a=new Uint8Array(64).fill(128);const b=heightToNormal(a,4);for(let i=0;i<b.length;i+=4)assert.deepEqual([...b.slice(i,i+4)],[128,128,255,255]);});
test('zero strength is neutral',()=>{const a=Uint8Array.from({length:64},(_,i)=>i*3);assert.deepEqual([...heightToNormal(a,4,0).slice(0,4)],[128,128,255,255]);});
test('gradient changes normal and wrapping is finite',()=>{const a=new Uint8Array(64);for(let i=0;i<16;i++)a[i*4]=(i%4)*80;const b=heightToNormal(a,4);assert.notEqual(b[4],128);assert.equal(b[3],255);assert.throws(()=>heightToNormal(a,3));});
