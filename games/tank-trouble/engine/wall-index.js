import {cacheCanonicalStaticArray} from '../../../protocol/game/match-format.js';

// Derived data keyed by the immutable round layout. Not part of state,
// observations, or replay hashes. Ad hoc/mutable test geometry stays linear.
const indexes = new WeakMap();
const MARGIN = 0.001;
const EPS = 1e-7;

export function indexRoundWalls(walls, width, height, cell) {
  if (indexes.has(walls)) return;
  for (const wall of walls) Object.freeze(wall);
  Object.freeze(walls);
  cacheCanonicalStaticArray(walls);
  const cols=Math.ceil(width/cell),rows=Math.ceil(height/cell);
  const col=x=>Math.max(0,Math.min(cols-1,Math.floor(x/cell)));
  const row=y=>Math.max(0,Math.min(rows-1,Math.floor(y/cell)));
  const buckets=Array.from({length:cols*rows},()=>[]);
  walls.forEach((w,id)=>{
    // On a cell boundary, put a wall in both adjacent cells.
    const x0=col(Math.min(w.x1,w.x2)-MARGIN),x1=col(Math.max(w.x1,w.x2)+MARGIN);
    const y0=row(Math.min(w.y1,w.y2)-MARGIN),y1=row(Math.max(w.y1,w.y2)+MARGIN);
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) buckets[y*cols+x].push(id);
  });
  const windows=new Map();
  indexes.set(walls,{cols,col,row,buckets,windows});
}

export function sweptWallCandidates(walls,x,y,dx,dy,radius) {
  const index=indexes.get(walls);
  if (!index||!Number.isFinite(x+y+dx+dy+radius)) return walls;
  const {cols,col,row,buckets,windows}=index;
  // Cover the whole sweep expanded by radius, plus the narrow-phase tolerances
  // for endpoint overlaps and hits just before t=0 or after t=1.
  const padX=radius+MARGIN+EPS*Math.abs(dx), padY=radius+MARGIN+EPS*Math.abs(dy);
  const x0=col(Math.min(x,x+dx)-padX),x1=col(Math.max(x,x+dx)+padX);
  const y0=row(Math.min(y,y+dy)-padY),y1=row(Math.max(y,y+dy)+padY);
  const small=x1-x0<=1&&y1-y0<=1;
  const key=(y0*cols+x0)*4+(x1-x0)+2*(y1-y0);
  if (small&&windows.has(key)) return windows.get(key);
  let ids=buckets[y0*cols+x0];
  if(x0!==x1||y0!==y1){
    const merged=new Set();
    for(let cy=y0;cy<=y1;cy++) for(let cx=x0;cx<=x1;cx++){
      for(const id of buckets[cy*cols+cx]) merged.add(id);
    }
    ids=[...merged].sort((a,b)=>a-b);
  }
  // Preserve original order: exact corner ties can accumulate normals.
  const candidates=ids.map(id=>walls[id]);
  if(small) windows.set(key,candidates);
  return candidates;
}
