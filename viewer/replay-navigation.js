export function roundIndexAtFrame(rounds, frame) {
  let low=0, high=rounds.length;
  while (low+1<high) {
    const middle=low+Math.floor((high-low)/2);
    if (rounds[middle].start<=frame) low=middle;
    else high=middle;
  }
  return low;
}
export const playbackTickAt = (clock, now) =>
  clock.startTick + Math.max(0, now - clock.startMs) * clock.rate * clock.speed / 1000;

export function setPlaybackSpeed(clock, now, speed) {
  clock.startTick = playbackTickAt(clock, now);
  clock.startMs = now;
  clock.speed = speed;
}
