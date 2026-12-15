// Index recorded rounds, not the planned count: a stopped replay may end early.
export function indexReplayRounds(frames) {
  const rounds = [];
  for (const [index, frame] of frames.entries()) {
    const round = frame.state.round ?? 1;
    const last = rounds.at(-1);
    if (last?.round === round) last.end = index;
    else rounds.push({ round, start: index, end: index });
  }
  return rounds;
}

function atOrBefore(items, target, key, first = 0) {
  let low = first;
  let high = items.length;
  while (low + 1 < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (key(items[middle]) <= target) low = middle;
    else high = middle;
  }
  return low;
}

export const roundIndexAtFrame = (rounds, frame) => atOrBefore(rounds, frame, round => round.start);
export const replayFrameAtTick = (frames, tick, first) => atOrBefore(frames, tick, frame => frame.tick, first);
export const playbackTickAt = (clock, now) =>
  clock.startTick + Math.max(0, now - clock.startMs) * clock.rate * clock.speed / 1000;

export function setPlaybackSpeed(clock, now, speed) {
  clock.startTick = playbackTickAt(clock, now);
  clock.startMs = now;
  clock.speed = speed;
}
