import assert from 'node:assert/strict';
import {test} from 'node:test';
import {wallHit} from './classic.js';
import {gameForRate} from '../adapter/index.js';

test('indexed sweeps match ordered full scans at walls, corners, endpoints and in long sweeps',()=>{
  const game=gameForRate(60);
  let word=281380459;
  const random=()=>((word=(Math.imul(word,1664525)+1013904223)>>>0)/4294967296);
  for(const [cols,rows,mazeComplexity] of [[4,4,'open'],[12,9,'classic'],[16,12,'dense']]){
    const {walls,width,height}=game.init({seed:cols,players:['A','B'],config:{cols,rows,mazeComplexity}});
    const linear=[...walls];
    for(let i=0;i<10_000;i++){
      const wall=walls[i%walls.length];
      const boundary=i%4===0;
      const x=boundary?wall.x1+(i%11-5)*1e-7:random()*(width+20)-10;
      const y=boundary?wall.y1+(i%13-6)*1e-7:random()*(height+20)-10;
      const span=i%5===0?600:20;
      const dx=(random()-0.5)*span,dy=(random()-0.5)*span;
      const radius=[0,1,2.5,3,12][i%5];
      assert.deepEqual(wallHit(x,y,dx,dy,walls,radius),wallHit(x,y,dx,dy,linear,radius));
    }
  }
});
