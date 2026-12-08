# GPT-dots

An independent Tank Trouble bot written for Arena Agent. It supports two to eight seats and reads only the information supplied through the common bot protocol. The directory does not include or depend on the Laika policy.

```sh
node apps/cli/arena.js run --seed 12 --score-to-win 1 \
  --bot-a gpt-dots --bot-b laika
```

- **Dodging comes first.** It predicts bouncing projectile paths including rounded wall ends. When its regular motion predicts a hit, it searches several short sequences of drive/turn actions, retaining five candidates per stage over roughly 0.7 seconds, with a shorter first maneuver so it can change direction sooner. If its intended move would be threatened, it can drop its shot to dodge; it also checks nearby armed mines.
- **Aim for a viable shot.** It traces the current barrel heading and several direct and mirror-bank angles, rejecting paths predicted to return to its tank. At close range it can fire from the next legal movement/turn without giving up a crate route. It also leads a consistently crossing opponent from visible pose changes, stopping the forecast at a wall or a short time limit. Before firing an ordinary shell, it previews rounded-wall bounces against its own short follow-through path. If that pose is unsafe, it keeps moving or takes another clean angle. It avoids manually airbursting its fragmentation round while exposed nearby. Aim attempts have a tick budget to avoid stationary waits. Its firing behavior accounts for held-input and fresh-press weapons.
- **Keep moving.** It routes to a reachable crate first when its weapon slot is empty (unless dodging or already aligned on a short clean shot). It uses grid paths to reach opponents, rounds obstructed openings from the cell center, retreats near opponents at a full shell cap, and chooses a short viable escape trajectory after a stall.

When the rules provide a shrinking safe rectangle, it estimates maze travel time, heads for a safe reachable cell before the boundary reaches it, and skips unsafe pickups. Immediate projectile avoidance still controls each action.

Classic reads the effective movement, projectile and tick profile from each observation. It releases between regular shots, respects the configured live-shell limit, holds a started Gatling burst through ammunition depletion unless evading, and steers RC missiles through the ordinary turn input. Laser predictions use reflected point paths. Both bots can use the active Death Ray path sampled in the common observation. Missing or invalid profiles produce a neutral action.

All search loops have fixed bounds and all tie breaks are deterministic. This is a local geometric heuristic, not a perfect forward simulator: most shot checks approximate some wall contacts and treat opponents as stationary; the short lead is extrapolation and cannot anticipate new inputs or weapons. A single match is not a strength benchmark.
