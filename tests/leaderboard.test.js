import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import {createMatchStandings,openLeaderboard} from '../apps/cli/leaderboard.js';

test('save completed results atomically and aggregate after reopening; never inflate by re-saving a match',async t=>{
  const root=await mkdtemp(join(tmpdir(),'arena-board-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const board=openLeaderboard(root,'tank-trouble');
  assert.deepEqual(await board.list(),{rows:[],skipped:0});
  const a=randomUUID(),b=randomUUID();
  const first=[{id:'fox',name:'Fox',score:3,kills:0,color:'#528adf'},{id:'dog',name:'Dog',score:0,kills:2}];
  const second=[{id:'fox',name:'Fox',score:0,kills:1,color:'#528adf'},{id:'dog',name:'Dog',score:3,kills:2}];
  await Promise.all([board.save(a,first),board.save(b,second)]);
  await board.save(a,first);
  await writeFile(join(root,'.arena','leaderboard','tank-trouble',randomUUID()+'.json'),'{broken');
  assert.deepEqual(await openLeaderboard(root,'tank-trouble').list(),{rows:[
    {id:'dog',name:'Dog',score:3,kills:4,matches:2,rank:1},
    {id:'fox',name:'Fox',score:3,kills:1,matches:2,rank:2,color:'#528adf'},
  ],skipped:1});
});

test('only completed, unique registered FFA bots count; trusted events supply kills',()=>{
  const players=['A','B'];
  const start={type:'start',manifest:{players,botVersions:{A:{id:'fox'},B:{id:'dog'}}},readiness:{A:'ready',B:'ready'}};
  const result={reason:'round-limit',scores:{A:1,B:0}};
  const tracker=createMatchStandings(new Map([['fox',{name:'Fox',color:'#543211'}]]));
  tracker.record(start);
  tracker.record({type:'tick',events:[{type:'destroyed',ownerId:'A',tankId:'B'}]});
  assert.deepEqual(tracker.finish(result),[
    {id:'fox',name:'Fox',score:1,kills:1,color:'#543211'},
    {id:'dog',name:'dog',score:0,kills:0},
  ]);
  for (const reason of ['stopped','startup_failed','tick_limit']) assert.equal(tracker.finish({reason}),null);
  for (const event of [
    {...start,state:{teamScores:{}}},
    {...start,readiness:{A:'ready',B:'timeout'}},
    {...start,manifest:{players,botVersions:{A:{id:'fox'},B:{kind:'human'}}}},
    {...start,manifest:{players,botVersions:{A:{id:'fox'},B:{id:'fox'}}}},
  ]) {
    tracker.record(event);
    assert.equal(tracker.finish(result),null);
  }
});

test('matches using a benchmark-only bot never enter the leaderboard',()=>{
  const tracker=createMatchStandings(new Map([['load-test',{benchmarkOnly:true}]]));
  tracker.record({type:'start',manifest:{players:['A','B'],botVersions:{A:{id:'fox'},B:{id:'load-test'}}},
    readiness:{A:'ready',B:'ready'}});
  assert.equal(tracker.finish({reason:'round-limit',scores:{A:1,B:0}}),null);
});
