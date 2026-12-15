import { createReplayRound, restoreReplayRound } from './replay-timeline.js';
import { createReplayRoundCache, openReplayStore } from './replay-store.js';

// A single gzip stream has no random access: build its local round index in
// one pass, then read back only the current round and its prefetched neighbor.
export async function readReplay(file,{createReplayReconstructor,parseReplayLine,MAX_REPLAY_LINE,resolveGame,signal,progress,openStore=openReplayStore}) {
  signal.throwIfAborted();
  if (typeof DecompressionStream !== 'function') throw new Error('当前浏览器不支持 gzip 回放，请使用新版浏览器。');
  let game,manifest,readiness,round,roundNumber,roundEvents=0,bytes=0,ticks=0,totalEvents=0;
  const rounds=[];
  const reconstruct=createReplayReconstructor(input=>(game=resolveGame(input)),{mode:'playback'});
  const store=await openStore();
  let reader, handedOff=false;
  const cancel=()=>{ void reader.cancel().catch(()=>{}); };
  const report=()=>progress({bytes,total:file.size,ticks,round:roundNumber??0});
  const flushRound=async()=>{
    const data=round.snapshot();
    await store.put(roundNumber,data);
    rounds.push({round:roundNumber,start:data.start,end:data.end,events:roundEvents});
    signal.throwIfAborted();
  };
  let pending='',number=0,nextYield=performance.now()+14;
  function parseLine(line) {
    number++;
    if (line.length>MAX_REPLAY_LINE) throw new Error(`第 ${number} 行过长。`);
    if (!line.trim()) return null;
    try {
      const row=parseReplayLine(line);
      const view=reconstruct.push(row);
      if (row.type==='start') {
        manifest=row.manifest;
        readiness=row.readiness??null;
      }
      return row.type==='start'||row.type==='tick' ? view : null;
    } catch(error) {
      throw new Error(`第 ${number} 行：${error.message}`);
    }
  }
  function append(view) {
    round.append(view);
    const count=view.events?.length??0;
    roundEvents+=count;
    totalEvents+=count;
    ticks=view.state.tick;
  }
  function add(view) {
    const next=view.state.round??1;
    if (next===roundNumber) { append(view); return; }
    const start=()=>{
      round=createReplayRound(manifest.players,view.state.tick,round?.kills);
      roundNumber=next;
      roundEvents=0;
      append(view);
    };
    if (!round) return start();
    return flushRound().then(start);
  }
  try {
    signal.throwIfAborted();
    reader=file.stream().pipeThrough(new TransformStream({transform(chunk,controller){
      bytes+=chunk.byteLength;
      controller.enqueue(chunk);
    }})).pipeThrough(new DecompressionStream('gzip'))
      .pipeThrough(new TextDecoderStream('utf-8',{fatal:true})).getReader();
    signal.addEventListener('abort',cancel,{once:true});
    report();
    while (true) {
      const {done,value}=await reader.read();
      signal.throwIfAborted();
      if (done) break;
      const lines=(pending+value).split('\n');
      pending=lines.pop();
      if (pending.length>MAX_REPLAY_LINE) throw new Error(`第 ${number+1} 行过长。`);
      for (const line of lines) {
        const view=parseLine(line);
        const wait=view&&add(view);
        if (wait) await wait;
        if ((number&31)===0 && performance.now()>=nextYield) {
          report();
          await new Promise(resolve=>setTimeout(resolve,0));
          signal.throwIfAborted();
          nextYield=performance.now()+14;
        }
      }
    }
    if (pending) {
      const view=parseLine(pending);
      if(view) await add(view);
    }
    const {result}=reconstruct.finish();
    await flushRound();
    report();
    const cache=createReplayRoundCache(store,data=>restoreReplayRound(game,manifest.players,data));
    await cache.read(rounds[0].round);
    signal.throwIfAborted();
    handedOff=true;
    return {manifest,readiness,cache,ticks,result,done:true,totalEvents,rounds};
  } finally {
    signal.removeEventListener('abort',cancel);
    if (reader) {
      await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
    if (!handedOff) store.close();
  }
}
