import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { gameForRate } from '../games/tank-trouble/adapter/index.js';
import * as reconstruct from '../replay/reconstruct.js';
import { MATCH_FORMAT } from '../protocol/game/match-format.js';
import { createReplayRound, restoreReplayRound } from '../viewer/replay-timeline.js';
import { openReplayStore, createReplayRoundCache } from '../viewer/replay-store.js';
import { roundIndexAtFrame } from '../viewer/replay-navigation.js';
import { readReplay } from '../viewer/replay-loader.js';

const players=['A','B'];
const hash='f'.repeat(64);

function fixture(rate=60) {
  const game=gameForRate(rate);
  const manifest={format:MATCH_FORMAT,game:game.id,rulesVersion:game.version,tickRate:game.tickRate,
    seed:113,config:{roundLimit:6,maxTicks:35},players,maxTicks:10_000};
  let state=game.init(manifest);
  const rows=[{type:'start',manifest,hash,readiness:{A:'ready',B:'ready'}}];
  const frames=[{state}];
  let result;
  for(let tick=0;!(result=state.result);tick++){
    const actions={
      A:{throttle:1,turn:tick%3-1,fire:tick%9===0},
      B:{throttle:tick%3-1,turn:tick%2,fire:tick%15===0},
    };
    const input=Object.fromEntries(players.map(id=>[id,{submitted:actions[id],accepted:actions[id],fallback:null}]));
    if(tick%31===0) input.B={...input.B,submitted:null,fallback:'timeout'};
    const next=game.step(state,actions);
    state=next.state;
    rows.push({type:'tick',tick,hash,input,events:next.events});
    frames.push({state,input,events:next.events});
  }
  rows.push({type:'end',result});
  return {game,rows,frames};
}

test('lazy checkpoints reconstruct exact state and input across seeks and round transitions',()=>{
  for(const rate of [25,30,60]){
    const {game,frames}=fixture(rate);
    const rounds=[], hydrated=[];
    let current, previous;
    for(const [index,frame] of frames.entries()){
      if(frame.state.round!==previous){
        if(current) hydrated.push(restoreReplayRound(game,players,structuredClone(current.snapshot())));
        current=createReplayRound(players,index,current?.kills,19);
        previous=frame.state.round;
        rounds.push({round:previous,start:index});
      }
      current.append(frame);
    }
    hydrated.push(restoreReplayRound(game,players,structuredClone(current.snapshot())));
    assert.equal(rounds.length,6);
    const last=frames.length-1;
    const boundary=rounds[3].start;
    for (const index of [last,0,19,20,47,48,boundary,boundary-1,boundary+1,1,last-1,last,last-7]){
      const expected=frames[index];
      const actual=hydrated[roundIndexAtFrame(rounds,index)].frame(index);
      assert.deepEqual(actual.state,expected.state);
      assert.equal(Object.isFrozen(actual.state.walls),true);
      assert.deepEqual(actual.events,expected.events??[]);
      const actions=expected.input&&Object.fromEntries(players.map(id=>{
        const {accepted,fallback}=expected.input[id];
        return [id,fallback?{action:accepted,fallback}:accepted];
      }));
      assert.deepEqual(actual.actions,actions);
    }
  }
});

test('per-round snapshots retain lethal markers and carry cumulative kill counters',()=>{
  const game={step:state=>({state:{...state,tick:state.tick+1}})};
  const writer=createReplayRound(players,0,undefined,2);
  const action={throttle:0,turn:0,fire:false};
  const input=Object.fromEntries(players.map(id=>[id,{accepted:action,fallback:null}]));
  for(let tick=0;tick<=4;tick++){
    writer.append({state:{tick,round:1},...(tick?{input}:{}),events:tick===3?[
      {type:'hit',bulletId:'b1',tankId:'B',x:5,y:6},
      {type:'destroyed',bulletId:'b1',tankId:'B',ownerId:'A'}
    ]:[]});
  }
  const timeline=restoreReplayRound(game,players,writer.snapshot());
  assert.deepEqual(timeline.frame(4).kills,{A:1,B:0});
  assert.deepEqual(timeline.frame(1).kills,{A:0,B:0});
  assert.deepEqual(timeline.lethalIndex.impacts.get(3),[{x:5,y:6,ownerId:'A'}]);
  assert.equal(timeline.lethalIndex.rounds.get(1).get('b1').index,3);
  assert.equal(timeline.events.length,2);
  const next=createReplayRound(players,5,writer.kills);
  next.append({state:{tick:5,round:2},input});
  assert.deepEqual(restoreReplayRound(game,players,next.snapshot()).frame(5).kills,{A:1,B:0});
});

test('prefetch and a simultaneous seek reuse one read, and only two rounds are cached',async()=>{
  const store=await openReplayStore(null);
  let reads=0;
  const get=store.get;
  store.get=id=>{reads++;return get(id);};
  for(let id=1;id<=3;id++) await store.put(id,{id});
  const cache=createReplayRoundCache(store,data=>data);
  await cache.read(1);
  const prefetch=cache.read(2);
  assert.equal(prefetch,cache.read(2));
  await prefetch;
  assert.equal(reads,2);
  await cache.read(3);
  assert.equal(cache.peek(1),undefined);
  assert.equal((await cache.read(1)).id,1);
  assert.equal(reads,4);
  cache.close();
  await assert.rejects(cache.read(2),/已关闭/);
});

test('gzip loader reports bytes and reconstructed ticks, supports abort, and rejects incomplete replays',async()=>{
  const {game,rows,frames}=fixture();
  const toFile = rows => new Blob([gzipSync(rows.map(row=>JSON.stringify(row)).join('\n'))]);
  const file=toFile(rows);
  const options={...reconstruct,resolveGame:()=>game};
  const reports=[];
  const replay=await readReplay(file,{...options,signal:new AbortController().signal,progress:row=>reports.push(row)});
  assert.equal(reports[0].bytes,0);
  assert.equal(reports.at(-1).bytes,file.size);
  assert.equal(reports.at(-1).ticks,frames.length-1);
  const round=replay.rounds[roundIndexAtFrame(replay.rounds,200)].round;
  assert.deepEqual((await replay.cache.read(round)).frame(200).state,frames[200].state);
  replay.cache.close();
  assert.equal(replay.result.reason,'round-limit');
  const abort=new AbortController();
  await assert.rejects(readReplay(file,{...options,signal:abort.signal,progress:()=>abort.abort()}),{name:'AbortError'});
  await assert.rejects(readReplay(toFile(rows.slice(0,-1)),{...options,signal:new AbortController().signal,progress:()=>{}}),/missing end/);
});
