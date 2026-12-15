# 负载测试 bot（`load-test`）

用于给整套 Arena 系统做负载测试的注册 bot。它不是竞技策略：动作只是按 tick 和席位相位生成的简单合法动作，主要工作是通过环境变量注入可控的 CPU/内存负载，模拟真实多席对局中的计算压力、尾延迟尖峰和开场冷启动。

- 目录：`bots/load-test/`
- 注册 id：`load-test`，显示名：`负载测试`
- 入口：`bot.js`，依赖：`profile.js`
- 协议：标准 Bot JSONL 协议 v1；动作始终合法且由 tick 确定，回放可正常 `verify`

## 负载配置（环境变量）

环境变量由宿主进程继承，**设置在启动 Arena 的命令上**，不是写在 bot 参数里：

```sh
LOAD_TICK_FRACTION=0.8 node apps/cli/arena.js run --bot-a load-test --bot-b load-test ...
```

| 变量 | 默认值 | 含义 |
| --- | ---: | --- |
| `LOAD_TICK_FRACTION` | `0.6` | 每 tick 基础忙碌时间 = 比例 × tick 周期（`1000 / tickRate` ms）；范围 0–10 |
| `LOAD_TICK_MS` | 未设置 | 直接指定每 tick 基础忙碌毫秒，覆盖 `LOAD_TICK_FRACTION`；范围 0–10000 |
| `LOAD_JITTER` | `0.4` | 基础忙碌时间的随机抖动幅度（`1 ± jitter` 均匀分布）；范围 0–1 |
| `LOAD_BURST_EVERY` | `90` | 每多少个 tick 触发一次突发；`0` 关闭 |
| `LOAD_BURST_OFFSET` | `0` | 首次突发的 tick（之后每 `LOAD_BURST_EVERY` 个 tick 一次） |
| `LOAD_BURST_MS` | `12` | 突发 tick 额外忙碌毫秒；范围 0–10000 |
| `LOAD_STARTUP_TICKS` | `1` | 前 N 个 tick 追加冷启动尖峰 |
| `LOAD_STARTUP_MS` | `25` | 冷启动 tick 的额外忙碌毫秒；范围 0–60000 |
| `LOAD_ALLOC_MB` | `0` | 每 tick 额外分配并短暂保留的 Buffer MB 数（制造 GC 压力）；范围 0–16，保留最近 4 块 |
| `LOAD_SEED` | `1` | 抖动 PRNG 种子；每席位用 `LOAD_SEED` 与 `playerId` 混合出独立序列 |

默认配置在 60Hz 下约为：基础 10ms ×（0.6–1.4）、每 90 tick 加 12ms 突发、tick 0 额外 25ms 冷启动。8 个席位同时运行时，会在可用核心不足时产生 CPU 争抢。它按墙钟忙等，不等于固定的 CPU 指令量；宿主或子进程被调度器抢占时，需结合实际对局频率和超时数解读。

- 逐席位抖动不同（由 `LOAD_SEED` + `playerId` 决定），8 席同款 bot 不会步调完全一致；
- 突发 tick 按全局 tick 对齐（相同环境变量下各席同时进入突发），便于测试“整批同时超时”的最坏情况；
- 忙碌循环按**墙钟**计时，遇到 OS 抢占/调度延迟会自然拉长响应时间，和真实 bot 的尾延迟表现一致；
- 动作完全由 tick 与席位相位决定（给定 `playerId` 固定），不依赖墙钟，回放校验不重跑 bot 也能通过。

## 用 8 个相同 bot 做负载测试

8 席都选 `load-test`（注册表允许多席使用同一 bot）：

### 非实时 CLI 压测

```sh
node apps/cli/arena.js run --seed 42 --simulation-rate 60 --round-limit 1 --max-ticks 600 \
  --bot-a load-test --bot-b load-test --bot-c load-test --bot-d load-test \
  --bot-e load-test --bot-f load-test --bot-g load-test --bot-h load-test
```

CLI `run` 是非实时模式，`timeoutMs` 默认 50ms（不再被 tick 周期裁剪）。要观察超时回退可以显式收紧预算：

```sh
# 每席每 tick 只给 20ms，而负载 bot 每 tick 忙 60ms
LOAD_TICK_MS=60 LOAD_STARTUP_TICKS=0 LOAD_BURST_EVERY=0 \
node apps/cli/arena.js run --seed 42 --simulation-rate 60 --round-limit 1 --max-ticks 4 \
  --timeout-ms 20 --out /tmp/arena-load-timeout \
  --bot-a load-test --bot-b load-test
```

### 实时 serve 压测

在启动 `serve` 的命令上设置负载环境变量，网页里 8 个席位都选「负载测试」：

```sh
LOAD_TICK_FRACTION=0.8 node apps/cli/arena.js serve
```

旧实时宿主会把预算裁剪到 60 Hz 的 16.67 ms 周期内。独立决策预算启用时，普通 tick 为 50 ms，每小局首 tick 为 100 ms；超出 16.67 ms 的运算可拖慢画面，但不自动算超时。对局结束后查看 `log/<matchId>.perf.json` 的 `host.timeoutTicks`、`multiSeatTimeoutTicks`、`seats.*.fallbackReasons.timeout` 和 `responseMs`，对比 `dispatchBudgetMs`。也可用回放 `node apps/cli/arena.js report <path>/match.jsonl.gz` 核对各席回退。

### 常用压测配方

| 目的 | 环境变量 |
| --- | --- |
| 关闭负载，验证协议/回放 | `LOAD_TICK_MS=0 LOAD_JITTER=0 LOAD_BURST_EVERY=0 LOAD_STARTUP_TICKS=0 LOAD_ALLOC_MB=0` |
| 模拟真实 8 席高负载（默认） | 不设置；需要更重可 `LOAD_TICK_FRACTION=0.8` |
| 制造高频超时（实时 serve） | `LOAD_TICK_MS=14 LOAD_JITTER=0.5 LOAD_BURST_MS=20`（靠近或越过约 15ms 实时预算） |
| 制造 GC/内存压力 | 追加 `LOAD_ALLOC_MB=1` 或 `2`（8 席 60Hz 下分配量较大，注意内存） |
| 复现开场全员超时 | 默认 `LOAD_STARTUP_TICKS=1 LOAD_STARTUP_MS=25`；调大可放大 |
| 测试长尾延迟/突发 | 调大 `LOAD_BURST_MS` 或调小 `LOAD_BURST_EVERY` |

## 注意

- 这个 bot 只用于负载/稳定性测试，不是参赛策略；注册为 `benchmarkOnly`，对局不计入排行榜。
- 8 个负载 bot 各自独立进程，忙等会真实占用 CPU 核；请勿与正式基准测试同时运行。
- 负载参数只影响响应耗时和内存分配，不影响动作合法性；`match.jsonl.gz` 可正常 `verify`。


## 可重复的 8 席实时基准

```sh
node scripts/bench-load.cjs . default 600 18840
```

从干净工作树运行，第四个参数是空闲本地端口。脚本启动真实 HTTP/SSE 宿主，固定种子 42、8 个测试进程、60 Hz、16×12 密集地图，达到目标 tick 后停止并严格校验录像。支持 `default`（原负载）、`neutral`（无注入负载）、`moderate`、`stress`。每次只跑一场，比较不同机器时不要混用数据。
