import {randomUUID} from 'node:crypto';
import {mkdir,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isPlayerColor} from '../../viewer/player-color.js';
import {countKills,emptyKillTotals,rankStandings} from '../../viewer/score-data.js';

const count=value=>Number.isSafeInteger(value)&&value>=0;
const botId=/^[a-z][a-z0-9-]{0,47}$/;
const matchId=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export function createMatchStandings(registry=new Map()) {
  let manifest, kills={}, eligible=false;
  return {
    get kills() {return kills;},
    record(event) {
      if (event.type==='start') {
        manifest=event.manifest;
        kills=emptyKillTotals(manifest.players);
        const ids=manifest.players.map(seat=>manifest.botVersions?.[seat]?.id);
        eligible=manifest.players.length>=2 && new Set(ids).size===ids.length &&
          ids.every(id=>typeof id==='string' && botId.test(id) && !registry.get(id)?.benchmarkOnly) &&
          manifest.players.every(seat=>event.readiness?.[seat]==='ready') &&
          !event.state?.teamScores;
      } else if(event.type==='tick') kills=countKills(kills,event.events,event.state?.teams);
    },
    finish(result) {
      if (!eligible || !['round-limit','score-target'].includes(result.reason)) return null;
      return manifest.players.map(seat=>{
        const {id}=manifest.botVersions[seat];
        const {name=id,color}=registry.get(id)??{};
        return {id,name,score:result.scores[seat],kills:kills[seat],...(color?{color}:{})};
      });
    }
  };
}

function validRows(rows) {
  return Array.isArray(rows)&&rows.length>=2&&rows.length<=8&&new Set(rows.map(row=>row?.id)).size===rows.length &&
    rows.every(row=>typeof row?.id==='string'&&botId.test(row.id)&&typeof row.name==='string'&&
      count(row.score)&&count(row.kills)&&(row.color===undefined||isPlayerColor(row.color)));
}

// One small atomic file per completed match: no shared read/modify/write
// between CLI and server processes, and no replay scan or per-tick disk I/O.
export function openLeaderboard(root,gameId) {
  const directory=join(root,'.arena','leaderboard',gameId);
  return {
    async save(id,rows) {
      if (!matchId.test(id)||!validRows(rows)) throw new Error('invalid leaderboard summary');
      await mkdir(directory,{recursive:true});
      const temp=join(directory,'.'+randomUUID());
      try {
        await writeFile(temp,JSON.stringify({endedAt:Date.now(),rows})+'\n',{flag:'wx'});
        await rename(temp,join(directory,id+'.json'));
      } finally {await rm(temp,{force:true}).catch(()=>{});}
    },
    async list() {
      const files=await readdir(directory,{withFileTypes:true}).catch(error=>{
        if (error.code==='ENOENT') return [];
        throw error;
      });
      const totals=new Map();
      let skipped=0;
      for (const file of files) {
        if (!file.isFile() || !file.name.endsWith('.json') || !matchId.test(file.name.slice(0,-5))) continue;
        try {
          const {endedAt,rows}=JSON.parse(await readFile(join(directory,file.name),'utf8'));
          if(!count(endedAt)||!validRows(rows)) throw new Error('invalid summary');
          for (const row of rows) {
            const previous=totals.get(row.id);
            const latest=!previous || endedAt>previous.endedAt || endedAt===previous.endedAt && file.name>previous.file;
            totals.set(row.id,{
              display:latest?row:previous.display,endedAt:latest?endedAt:previous.endedAt,file:latest?file.name:previous.file,
              score:(previous?.score??0)+row.score,kills:(previous?.kills??0)+row.kills,matches:(previous?.matches??0)+1
            });
          }
        } catch {skipped++;}
      }
      return {rows:rankStandings([...totals.values()].map(({display,score,kills,matches})=>({...display,score,kills,matches}))),skipped};
    }
  };
}
