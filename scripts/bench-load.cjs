const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {mkdtempSync,readFileSync}=require('node:fs');
const {join,resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const [cwdRaw,profile='default',limitRaw='480',prt='18840']=process.argv.slice(2),cwd=resolve(cwdRaw),limit=Number(limitRaw),port=Number(prt);
 assert(['default','neutral','moderate','stress'].includes(profile)&&Number.isSafeInteger(limit)&&limit>0&&Number.isInteger(port)&&port>0&&port<=65535,'usage: bench-load.cjs <checkout> [default|neutral|moderate|stress] [ticks] [port]');
 const dir=mkdtempSync('/tmp/arena-load-run-');
 const base='http://127.0.0.1:'+port;
 const overrides=profile==='neutral'?{LOAD_TICK_MS:'0',LOAD_BURST_EVERY:'0',LOAD_STARTUP_TICKS:'0',LOAD_JITTER:'0'}:profile==='moderate'?{LOAD_TICK_MS:'4',LOAD_BURST_MS:'10',LOAD_STARTUP_MS:'20'}:profile==='stress'?{LOAD_TICK_MS:'60',LOAD_JITTER:'0',LOAD_BURST_EVERY:'0',LOAD_STARTUP_TICKS:'0'}:{};
 const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('LOAD_'))),...overrides,XDG_CONFIG_HOME:dir};
 const child=spawn(process.execPath,['apps/cli/arena.js','serve','--port',String(port),'--out',dir],{cwd,env,stdio:['ignore','pipe','inherit']});
 const exit=once(child,'exit');
 let response, reader;
 const deadline=AbortSignal.timeout(120000);
 try{
  await Promise.race([once(child.stdout,'data'),exit.then(()=>{throw Error('server exited')})]);
  response=await fetch(base+'/api/events',{signal:deadline});
  reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  const post=(path,data)=>fetch(base+path,{method:'POST',body:JSON.stringify(data),headers:{'content-type':'application/json'},signal:deadline});
  const seats=Object.fromEntries([...'ABCDEFGH'].map(id=>[id,{bot:'load-test'}]));
  const start=await post('/api/match',{mode:'custom',seed:42,simulationRate:60,roundLimit:20,cols:16,rows:12,mazeComplexity:'dense',shrinkCenter:'random',seats});
  const payload=await start.json();
  assert.equal(start.status,202,JSON.stringify(payload));
  const {matchId}=payload;
  let pending='', stop, first=null,tick0=null,firstTurnBudget;
  outer:while(true){
   const {done,value}=await reader.read(); if(done)throw Error('early EOF');
   pending+=value;
   let sep;
   while((sep=pending.indexOf('\n\n'))>=0){
    const part=pending.slice(0,sep);pending=pending.slice(sep+2);
    if(!part.startsWith('data: '))continue;
    const row=JSON.parse(part.slice(6));
    if(row.type==='error')throw Error(row.message);
    if(row.type==='start'){first=row.manifest;firstTurnBudget=first.firstTurnTimeoutMs;assert.equal(Object.values(row.readiness).filter(v=>v==='ready').length,8);}
    if(row.type==='tick'){
     if(row.tick===0)tick0=Object.values(row.input).filter(r=>r.fallback==='timeout').length;
     if(!stop&&row.tick>=limit-1)stop=post('/api/stop',{matchId}).then(async r=>assert(r.ok,await r.text()));
    }
    if(row.type==='end')break outer;
   }
  }
  await stop;assert(first&&first.realtime&&first.tickRate===60&&first.players.length===8);
  const path=join(dir,'tank-trouble',matchId,'match.jsonl.gz');
  const sidecar=join(cwd,'log',matchId+'.perf.json');
  const perf=JSON.parse(readFileSync(sidecar,'utf8'));
  const verify=JSON.parse(execFileSync(process.execPath,['apps/cli/arena.js','verify',path],{cwd,encoding:'utf8'}));
  const h=perf.host;
  console.log(JSON.stringify({profile,dir,matchId,verify,tick0,firstTurnBudget,tps:h.ticks/(h.combat.wallMs/1000),ticks:h.ticks,timeout:Object.values(perf.seats).reduce((s,p)=>s+(p.fallbackReasons.timeout??0),0),timeoutTicks:h.timeoutTicks,multi:h.multiSeatTimeoutTicks,overAccepted:Object.values(perf.seats).reduce((s,p)=>s+p.overBudgetAccepted,0),budget:h.dispatchBudgetMs,floor:h.budgetFloorTicks,interval:h.tickIntervalMs,record:h.recordAndPublishMs,loop:h.eventLoopDelayMs,hostCpu:h.combat.cpuPercent,sidecar,path}));
 }finally{await reader?.cancel().catch(()=>{});child.kill();await exit;}
})().catch(e=>{console.error(e);process.exitCode=1});
