import assert from 'node:assert/strict';
import {test} from 'node:test';
import {init,step} from './classic.js';
import {gameForRate} from '../adapter/index.js';

const players=[...'ABCDE'];
function arena(config={}) {
  const s=init({seed:71,players,config:{humanProtectionSeats:['A','B'],pickups:false,...config}},60);
  s.walls=[];
  for(const [i,t] of s.tanks.entries()) Object.assign(t,{x:100+120*i,y:100,angle:0});
  return s;
}
const tank=(s,id)=>s.tanks.find(t=>t.id===id);
const shot=(id,owner,target)=>({id,owner,kind:'shell',x:target.x-20,y:target.y,vx:7,vy:0,ttl:20,ownerArmed:true});

test('a bot elimination drops human protection on the following tick, not during simultaneous damage',()=>{
  const s=arena();
  const {humanProtection}=gameForRate(60,{humanProtection:true}).observe(s,'C');
  assert.deepEqual(humanProtection,{seats:['A','B'],active:true});
  assert.equal(tank(s,'A').invulnerable,false);
  tank(s,'B').shield=true;
  s.bullets=[shot('to-D','C',tank(s,'D')),shot('to-A','E',tank(s,'A')),shot('to-B','D',tank(s,'B'))];
  const first=step(s,{});
  assert.deepEqual(first.events.filter(e=>e.type==='destroyed').map(e=>e.tankId),['D']);
  assert.equal(tank(first.state,'B').shield,true);
  assert.equal(first.state.humanProtectionActive,false);
  const second=step(first.state,{});
  assert.deepEqual(second.events.filter(e=>e.type==='destroyed').map(e=>e.tankId),['A']);
  assert.equal(tank(second.state,'B').alive,true);
  assert.equal(tank(second.state,'B').shield,false);
});

test('human self-hits, attacks by other humans and zone elimination are unaffected',()=>{
  const s=arena();
  s.bullets=[shot('self','A',tank(s,'A')),shot('other-human','A',tank(s,'B'))];
  assert.deepEqual(step(s,{}).events.filter(e=>e.type==='destroyed').map(e=>e.tankId),['A','B']);
  const zone=arena({shrinkAfterSeconds:0,shrinkDurationSeconds:1});
  zone.tick=zone.zone.endTick;
  zone.zone.outsideTicks.A=zone.zone.graceTicks-1;
  const {events}=step(zone,{});
  assert.equal(events.find(e=>e.type==='zone-eliminated')?.tankId,'A');
});

test('bot Death Ray can hit other bots through protected humans; the ordinary rules stay unchanged',()=>{
  const s=arena();
  Object.assign(tank(s,'A'),{x:220,y:100,shield:true});
  Object.assign(tank(s,'B'),{x:220,y:220});
  Object.assign(tank(s,'C'),{x:100,y:100,weapon:'death-ray',beamId:'ray',beamUntil:20,
    beamPath:[{x:125,y:100},{x:480,y:100}]});
  Object.assign(tank(s,'D'),{x:315,y:100});
  const result=step(s,{});
  assert.deepEqual(result.events.filter(e=>e.type==='destroyed').map(e=>e.tankId),['D']);
  assert.equal(tank(result.state,'A').shield,true);
  assert.ok(!Object.hasOwn(init({seed:71,players,config:{}},60),'humanProtectionActive'));
});

test('protected rules require real, distinct occupied seats and at least three opposing bot seats',()=>{
  for(const seats of [[],['A','A'],['Z'],['A','B','C'],null]) {
    assert.throws(()=>arena({humanProtectionSeats:seats}),/human protection requires/);
  }
  assert.throws(()=>gameForRate(60).init({seed:0,players,config:{humanProtectionSeats:['A']}}),/rules version/);
  assert.throws(()=>gameForRate(60,{humanProtection:true}).init({seed:0,players}),/rules version/);
});
