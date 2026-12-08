// Shared presentation calculations. Never included in the simulation state hash.
export const emptyKillTotals = players => Object.fromEntries(players.map(id=>[id,0]));

export function countKills(current,events,teams) {
  let next=current;
  const seen=new Set();
  for (const event of events ?? []) {
    if (event?.type!=='destroyed') continue;
    const owner=event.ownerId;
    const victim=event.tankId;
    if (owner==null || victim==null || owner===victim || (teams?.[owner] != null && teams[owner] === teams[victim]) || seen.has(victim) ||
        !Object.hasOwn(current,owner) || !Object.hasOwn(current,victim)) continue;
    if (next===current) next={...current};
    next[owner]++;
    seen.add(victim);
  }
  return next;
}

export function availableShellSlots(state,id) {
  const cap=state?.shellLimit;
  if (!Number.isSafeInteger(cap) || cap < 1 || cap > 32) return null;
  const limit=cap;
  const active=(state?.bullets ?? []).filter(b=>b?.owner===id && b.kind==='shell').length;
  return {limit,available:Math.max(0,limit-active)};
}

// Keep display ordering deterministic without breaking a genuine tie.
export function rankStandings(rows) {
  const sorted=[...rows].sort((a,b)=>b.score-a.score || b.kills-a.kills ||
    (a.id<b.id?-1:a.id>b.id?1:0));
  let rank=0;
  return sorted.map((row,index)=>{
    const previous=sorted[index-1];
    if (!previous || row.score!==previous.score || row.kills!==previous.kills) rank=index+1;
    return {...row,rank};
  });
}
