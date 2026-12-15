import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runMatch} from '../core/match.js';
import {setTimeout as delay} from 'node:timers/promises';

test('paced deadlines do not shorten bot windows; all prepared seats agree and late replies fall back',async()=>{
  const ids=[...'ABCDEFGH'], prepared=[], sent=[], rows=[];
  const game={id:'clock-test',version:'1',tickRate:60,neutralAction:()=>0,validateAction:value=>value,
    init:()=>({tick:0,roundTick:0,phase:'playing'}),
    observe:state=>state,
    step:state=>{
      const tick=state.tick+1;
      return {state:{tick,roundTick:tick%2,phase:'playing'},events:[]};
    }};
  const seats=Object.fromEntries(ids.map(id=>[id,{prepareAction(message){
    prepared.push([message.tick,id]);
    return (budget,expires)=>{
      assert.equal(prepared.filter(([tick])=>tick===message.tick).length,8);
      sent.push({tick:message.tick,budget,expires});
      return {value:1,receivedAt:expires+(id==='H'?1:-1)};
    };
  }}]));
  await runMatch({game,seats,seed:1,maxTicks:4,realtime:true,record:async row=>{
    rows.push(row);
    if (row.type==='tick'&&row.tick===0) await delay(35);
  }});
  assert.equal(rows[0].manifest.decisionTiming,'fixed');
  assert.equal(rows[0].manifest.firstTurnTimeoutMs,100);
  for(let tick=0;tick<4;tick++){
    const dispatch=sent.filter(row=>row.tick===tick);
    assert.equal(dispatch.length,8);
    assert.deepEqual([...new Set(dispatch.map(row=>row.budget))],[tick%2===0?100:50]);
    assert.equal(new Set(dispatch.map(row=>row.expires)).size,1);
    const {input}=rows[tick+1];
    assert.equal(input.A.accepted,1);
    assert.equal(input.H.accepted,0);
    assert.equal(input.H.fallback,'timeout');
  }
});
