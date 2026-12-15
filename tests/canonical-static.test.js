import assert from 'node:assert/strict';
import {test} from 'node:test';
import {canonical,cacheCanonicalStaticArray} from '../protocol/game/match-format.js';

test('static wall encoding is byte-identical while ordinary mutable arrays remain live',()=>{
  const layout=Object.freeze([Object.freeze({y2:64,x1:0,y1:0,x2:0}),Object.freeze({y2:64,y1:64,x2:64,x1:0})]);
  const mutable=[{y2:64,x1:0,y1:0,x2:0}, {y2:64,y1:64,x2:64,x1:0}];
  const expected=canonical({walls:mutable,tick:18});
  cacheCanonicalStaticArray(layout);
  assert.equal(canonical({tick:18,walls:layout}),expected);
  assert.throws(()=>cacheCanonicalStaticArray(mutable),/frozen static array/);
  mutable[0].x1=10;
  assert.notEqual(canonical({walls:mutable,tick:18}),expected);
});
