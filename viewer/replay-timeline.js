import { countKills, emptyKillTotals } from './score-data.js';
import { addLethalProjectileFrame } from './replay-highlight.js';

export const REPLAY_CHECKPOINT_INTERVAL = 120;
const EMPTY = Object.freeze([]);

// Validated Tank Trouble actions have exactly 18 states, so one byte per seat
// per tick suffices. Rejected submissions are not needed for playback.
const pack = ({throttle,turn,fire}) => (throttle+1)*6 + (turn+1)*2 + Number(fire);
const unpack = code => ({throttle:Math.floor(code/6)-1,turn:Math.floor(code/2)%3-1,fire:Boolean(code%2)});

export function createReplayRound(players,start,kills=emptyKillTotals(players),interval=REPLAY_CHECKPOINT_INTERVAL) {
  const checkpoints = [], inputs = [], fallbacks = new Map(), effects = new Map();
  let end=start-1;
  return {
    append({state,input,events=EMPTY}) {
      const index=++end-start;
      const block=Math.floor(index/interval);
      const slot=index%interval;
      kills=countKills(kills,events,state.teams);
      if (slot===0) {
        checkpoints.push({state,kills});
        inputs.push(new Uint8Array(interval*players.length));
      }
      if (input) for (const [seat,id] of players.entries()) {
        const {accepted,fallback}=input[id];
        inputs[block][slot*players.length+seat]=pack(accepted);
        if (fallback!==null) {
          if (!fallbacks.has(index)) fallbacks.set(index,new Map());
          fallbacks.get(index).set(id,fallback);
        }
      }
      if (events.length) effects.set(index,events);
    },
    snapshot() { return {start,end,interval,checkpoints,inputs,fallbacks,effects}; },
    get kills() { return kills; },
  };
}

export function restoreReplayRound(game,players,{start,end,interval,checkpoints,inputs,fallbacks,effects}) {
  const events=[], kills=[];
  const lethalIndex={rounds:new Map(),impacts:new Map()};
  const round=checkpoints[0].state.round;
  for (const [local,frameEvents] of effects) {
    const index=start+local;
    addLethalProjectileFrame(lethalIndex,round,frameEvents,index);
    for (const event of frameEvents) {
      const row={index,tick:index,event};
      events.push(row);
      if (event.type==='destroyed') kills.push(row);
    }
  }
  let cached=null;
  return {
    events,kills,lethalIndex,
    eventsAt:index=>effects.get(index-start)??EMPTY,
    frame(index) {
      if (!Number.isSafeInteger(index) || index<start || index>end) return undefined;
      if (cached?.tick===index) return cached;
      const local=index-start;
      const block=Math.floor(local/interval), checkpoint=block*interval;
      const actionsAt = localTick => {
        const offset=(localTick-checkpoint)*players.length;
        return Object.fromEntries(players.map((id,seat)=>[id,unpack(inputs[block][offset+seat])]));
      };
      const forward=cached && cached.tick>=start+checkpoint && cached.tick<index;
      let {state,kills} = forward ? cached : checkpoints[block];
      // IndexedDB structured cloning drops frozen status and WeakMap caches.
      if (!forward) game.prepareReplayState?.(state);
      for (let tick=(forward?cached.tick-start:checkpoint)+1;tick<=local;tick++) {
        state=game.step(state,actionsAt(tick)).state;
        kills=countKills(kills,effects.get(tick)??EMPTY,state.teams);
      }
      const actions=index>0 ? actionsAt(local) : undefined;
      if (actions && fallbacks.has(local)) for (const [id,fallback] of fallbacks.get(local)) {
        actions[id]={action:actions[id],fallback};
      }
      cached={tick:index,state,kills,actions,events:effects.get(local)??EMPTY};
      return cached;
    }
  };
}
