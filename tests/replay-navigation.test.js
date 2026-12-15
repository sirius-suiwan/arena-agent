import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexReplayRounds, roundIndexAtFrame, replayFrameAtTick, playbackTickAt, setPlaybackSpeed } from '../viewer/replay-navigation.js';

test('round navigation indexes recorded rounds, including a partial last one', () => {
  const frames = [1,1,1,2,2,3].map((round,tick)=>({tick,state:{round}}));
  const rounds = indexReplayRounds(frames);
  assert.deepEqual(rounds, [
    {round:1,start:0,end:2}, {round:2,start:3,end:4}, {round:3,start:5,end:5},
  ]);
  assert.deepEqual(frames.map((_,index)=>roundIndexAtFrame(rounds,index)), [0,0,0,1,1,2]);
});

test('frame lookup searches recorded ticks without stepping through skipped frames', () => {
  const frames = [0,1,2,5,6,100].map(tick=>({tick}));
  assert.equal(replayFrameAtTick(frames,0,0),0);
  assert.equal(replayFrameAtTick(frames,4.5,2),2);
  assert.equal(replayFrameAtTick(frames,6,2),4);
  assert.equal(replayFrameAtTick(frames,300,4),5);
});

test('speed changes preserve fractional playback position at all simulation rates', () => {
  for (const rate of [25,30,60]) {
    const clock={startTick:400,startMs:0,rate,speed:0.5};
    const atChange=400+rate*0.125;
    assert.equal(playbackTickAt(clock,250),atChange);
    setPlaybackSpeed(clock,250,4);
    assert.equal(playbackTickAt(clock,250),atChange);
    assert.equal(playbackTickAt(clock,500),atChange+rate);
  }
});
