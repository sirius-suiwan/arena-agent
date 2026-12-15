import {createHash,randomUUID} from 'node:crypto';
import {readFile,realpath} from 'node:fs/promises';
import {basename,extname,join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {normalizePlayerName} from '../../protocol/bot/player-name.js';
import {runMatch} from '../../core/match.js';
import {LocalBot} from '../../runners/local-process/index.js';
import {LAIKA_INSIGHT_POLICY,withLaikaInsight} from '../../games/tank-trouble/bots/laika-insight.js';
import {isPlayerColor} from '../../viewer/player-color.js';
import {gameForRate} from '../../games/tank-trouble/adapter/index.js';
import {createMatchStandings} from './leaderboard.js';
import {resolveTankRosterOptions} from './tank-options.js';

export const seatIds = Object.freeze([...'ABCDEFGH']);
export const controls = Object.freeze(['arrows','esdf','mouse']);
const recordObject = value => value!==null && typeof value==='object' && !Array.isArray(value);
export const playersForMode = (mode,paths={}) => [
  'A','B',...seatIds.slice(2).filter(id=>(id==='C' && mode==='local3') || paths[id]!==undefined)
];
export const humansForMode = mode => mode==='local3'?['A','B','C']:mode==='local2'?['A','B']:mode==='human'?['A']:[];

export function parseCustomSeats(roster,registry) {
  if (!recordObject(roster)) throw new Error('seats must be an object');
  const entries=Object.entries(roster);
  if (entries.length<2 || entries.length>seatIds.length) throw new Error('choose 2–8 seats');
  const paths={}, humanControls={}, colors={}, used=new Set();
  for (const [id,entry] of entries) {
    if (!seatIds.includes(id) || !recordObject(entry) || Object.keys(entry).some(key=>!['bot','control','color'].includes(key)) ||
        Object.hasOwn(entry,'bot')===Object.hasOwn(entry,'control')) {
      throw new Error('seat must be A–H and select exactly one bot or control');
    }
    if (Object.hasOwn(entry,'color')) {
      if (!isPlayerColor(entry.color)) throw new Error('color must be #RRGGBB for seat '+id);
      colors[id]=entry.color.toLowerCase();
    }
    if (Object.hasOwn(entry,'bot')) {
      if (typeof entry.bot!=='string' || !registry.has(entry.bot)) throw new Error('unknown registered bot for seat '+id);
      paths[id]=entry.bot;
    } else {
      if (!controls.includes(entry.control)) throw new Error('invalid human control for seat '+id);
      if (used.has(entry.control)) throw new Error('human controls must be unique (maximum 3 humans)');
      used.add(entry.control);
      humanControls[id]=entry.control;
    }
  }
  return {ids:seatIds.filter(id=>Object.hasOwn(roster,id)),paths,humanControls,colors};
}

export async function makeMatch({game,root,base,seed,config={},maxTicks,timeoutMs=50,mode='bots',realtime=false,paths={},registry=new Map(),human={},playerNames={},recorder,onRecord,roster,leaderboard}) {
  const custom=mode==='custom'?parseCustomSeats(roster,registry):null;
  if (custom) paths=custom.paths;
  const ids=custom?.ids ?? playersForMode(mode,paths);
  const humanControls=custom?.humanControls;
  const humanIds=humanControls?Object.keys(humanControls):humansForMode(mode);
  if (game.id==='tank-trouble') {
    const {humanProtection,humanProtectionSeats:_derived,...options}=config;
    config=resolveTankRosterOptions(options,ids.length);
    if (mode==='human') config={...config,classicSolo:true};
    // Only the roster, never the browser payload or a registered name, assigns the benefit.
    if (humanProtection===true&&humanIds.length&&ids.length-humanIds.length>2) {
      config={...config,humanProtectionSeats:ids.filter(id=>humanIds.includes(id))};
      game=gameForRate(game.tickRate,{humanProtection:true});
    }
  }
  if (maxTicks===undefined) maxTicks=game.matchTickLimit?.(config,ids.length)??game.defaultMatchTicks??3600;
  const names={...playerNames};
  const plans = await Promise.all(ids.map(async id => {
    if (humanIds.includes(id)) {
      if (!human[id]) throw new Error('no local controller for seat '+id);
      return {id,human:true,version:{kind:'human'}};
    }
    const fallback=id==='B'?'laika':'gpt-dots';
    const choice=paths[id] ?? fallback;
    const registered=registry.get(choice);
    if (registered && names[id]===undefined) names[id]=registered.name;
    const path = registered?.path ?? resolve(paths[id] ?? join(root,'bots',fallback,'bot.js'));
    const ext = extname(path);
    if (!['.py','.js','.mjs'].includes(ext)) throw new Error('bot extension must be .py, .js or .mjs');
    const sha256 = registered?.sha256 ?? createHash('sha256').update(await readFile(path)).digest('hex');
    const insight=game.id==='tank-trouble' && choice==='laika' &&
      (registered?.id==='laika' || !registered&&paths[id]===undefined&&fallback==='laika') &&
      await realpath(path)===join(await realpath(root),'bots','laika','bot.js');
    return {id,path,insight,registered,command:ext === '.py' ? 'python3' : process.execPath,version:{
      file:basename(path),sha256,...(registered?{id:registered.id,packageSha256:registered.packageSha256}:{}),
      ...(insight?{policy:LAIKA_INSIGHT_POLICY}:{})
    }};
  }));
  const matchId = randomUUID();
  const directory = join(base,game.id,matchId);
  const standings=leaderboard||onRecord?createMatchStandings(registry):null;
  const recording = await recorder(directory,standings?event=>{
    standings.record(event);
    onRecord?.(event,event.type==='start'||event.type==='tick'?{kills:standings.kills}:undefined);
  }:undefined);
  const startupSeats=Object.fromEntries(plans.map(plan=>{
    const {id}=plan;
    const fallback=plan.human?id:id==='B'?'Laika（复刻）':'GPT-dots';
    return [id,{name:normalizePlayerName(names[id])??fallback,status:plan.human?'ready':'pending'}];
  }));
  return {directory,matchId,startupSeats,rulesVersion:game.version,async run({signal,onSeatReady,beforeStart,diagnostics}={}) {
    const seats = {}, localBots = {};
    try {
      const setupAt=diagnostics&&performance.now();
      for (const plan of plans) {
        diagnostics?.prepareSeat(plan.id,plan.human?'human':'bot',plan.version.id);
        if (plan.human) seats[plan.id]=human[plan.id];
        else {
          const bot=new LocalBot(plan.command,[plan.path]);
          localBots[plan.id]=bot;
          seats[plan.id]=plan.insight?withLaikaInsight(bot):bot;
        }
      }
      diagnostics?.startup('processSetupMs',performance.now()-setupAt);
      const checkBots=readiness=>{
        for(const [id,bot] of Object.entries(localBots)) {
          if(readiness[id]!=='ready'||!bot.dead||signal?.aborted) continue;
          readiness[id]='process_exit';
          diagnostics?.ready(id,'process_exit');
          onSeatReady?.(id,{name:normalizePlayerName(names[id])??id,status:'process_exit'});
        }
      };
      const result=await runMatch({
        game,seats,seed,config,maxTicks,timeoutMs,mode,realtime,matchId,signal,onSeatReady,diagnostics,
        beforeStart:beforeStart?async readiness=>{
          checkBots(readiness);
          const outcome=await beforeStart(readiness);
          if(outcome) return outcome;
          checkBots(readiness);
          return signal?.aborted?{winner:null,reason:'stopped'}
            : Object.values(readiness).some(status=>status!=='ready')?{winner:null,reason:'startup_failed'}:null;
        }:undefined,
        playerNames:names,humanControls,playerColors:Object.fromEntries(plans.flatMap(plan=>{
          const color=custom?.colors[plan.id]??plan.registered?.color;
          return color?[[plan.id,color]]:[];
        })),record:message => recording.write(message),
        privilegedSeats:plans.filter(p=>p.insight).map(p=>p.id),
        botVersions:Object.fromEntries(plans.map(p=>[p.id,p.version]))
      });
      if (leaderboard) {
        const rows=standings.finish(result);
        if (rows) await leaderboard.save(matchId,rows).catch(error=>{
          console.warn('无法保存排行榜成绩（'+matchId+'）：'+error.message);
        });
      }
      return result;
    } finally {
      for (const seat of Object.values(seats)) seat.close?.();
      await recording.close();
    }
  }};
}
