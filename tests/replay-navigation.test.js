import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playbackTickAt, setPlaybackSpeed } from '../viewer/replay-navigation.js';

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
