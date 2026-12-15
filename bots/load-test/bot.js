import {createInterface} from 'node:readline';
import {createLoadProfile} from './profile.js';

const NAME = '负载测试';
const NEUTRAL = Object.freeze({throttle: 0, turn: 0, fire: false});

let profile = null;
let retained = [];
let sink = 0;

function applyLoad(tick) {
  const target = profile.targetMs(tick);
  const started = performance.now();
  if (profile.allocBytes > 0) {
    const block = Buffer.alloc(profile.allocBytes);
    block[0] = tick & 0xff;
    retained.push(block);
    if (retained.length > 4) retained.shift();
  }
  const deadline = started + target;
  if (deadline <= started) return;
  let accumulator = sink;
  while (performance.now() < deadline) {
    for (let i = 0; i < 512; i++) {
      accumulator = (Math.imul(accumulator ^ (i + tick), 1664525) + 1013904223) | 0;
    }
  }
  sink = accumulator;
}

function reply(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

for await (const line of createInterface({input: process.stdin, crlfDelay: Infinity})) {
  if (!line.trim()) continue;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    continue;
  }
  if (message?.type === 'start') {
    profile = createLoadProfile(process.env, {tickRate: message.tickRate, playerId: message.playerId ?? 'A'});
    for (const warning of profile.warnings) process.stderr.write('load-test: ' + warning + '\n');
    retained = [];
    sink = 0;
    reply({type: 'ready', protocol: 1, name: NAME});
  } else if (message?.type === 'observe' && Number.isInteger(message.tick)) {
    let action = NEUTRAL;
    try {
      if (!profile) {
        profile = createLoadProfile(process.env, {tickRate: 25, playerId: message.observation?.playerId ?? 'A'});
      }
      applyLoad(message.tick);
      action = profile.actionFor(message.tick);
    } catch (error) {
      process.stderr.write('load-test: ' + (error?.stack ?? error) + '\n');
    }
    reply({type: 'action', tick: message.tick, action});
  }
}
