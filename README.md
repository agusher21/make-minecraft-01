[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/agusher21/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/agusher21/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# TILTSTONE

A voxel sandbox on a floating quarry that tips when you lean on it.

Every block has weight, and the island is a scale. Mine stone out of one side and it
leans toward the hole. Bridge out to a drifting isle and the far end becomes a lever
arm: the deck rolls, loose drift slides downhill, and past the red line the whole island
capsizes and drops you into the dark. Gravity never changes — the world does.

**The twist changes what a good build is.** Height means nothing here; balance is
everything. A wide, symmetrical deck holds. A long bridge needs anchorstone piled on the
opposite rim to counterweight it. Your own body is mass too, so walking to the end of a
plank run is a decision.

## The run

Mine the underside for stone and anchorstone, bridge out to the three drifting isles,
gather **12 sunstones**, then come back to the beacon at the centre and press **E**.
The beacon only catches while the island is nearly level, so the last thing you build
has to be balance.

- **Lose:** capsize (the lean passes the red line and keeps going) or fall off the edge.
- **Restart:** `R`, or the button on the end screen — every run is a fresh island.

## Controls

| | |
|---|---|
| `W A S D` | walk (`Shift` sprints) |
| mouse | look (click the island to capture the mouse) |
| `Space` | jump |
| left click | mine |
| right click | place the selected block |
| `1` `2` `3` | stone / anchorstone / drift |
| `E` | light the beacon |
| `M` | mute |
| `R` | restart |
| `Esc` | pause |

## Blocks

| block | weight | role |
|---|---|---|
| sod, loam | 2 | the crust; mines into stone |
| stone | 3 | the body of the island, and what you build with |
| anchorstone | 6 | heavy basement rock — the counterweight |
| drift | 1 | pale loose rubble; slides first when the deck leans |
| glimmer | 4 | gold-flecked seam, mines into two stone |
| plinth, beacon | — | the centre; unbreakable |

## Layout

```
game/
  index.html        the page and its HUD/title/end markup
  style.css         the dusk interface
  main.js           boot, fixed-step loop, input, run state machine
  config.js         every tuning number (grid, balance, player, goal)
  world.js          voxel grid, island generation, chunk meshing, DDA ray
  island.js         the balance model: weight, lean, sliding drift, capsize
  player.js         first-person body, collision, auto-step
  render.js         three.js scene, dusk sky, sun, shadows, debris, beacon
  blocks.js         block kinds and the painted 64x64 texture atlas
  noise.js          seeded random and value noise
  sound.js          procedural WebAudio: thuds, ticks, chimes, creak
  hud.js            DOM HUD: sunstones, lean dial, hotbar, end screens
  shots.js          the four staged screenshot scenes
  vendor/three.min.js
screenshots/        real renders of the game
main.ts             hands the entry in: copies game/ and writes dossier.json
serve.ts            `node serve.ts` -> http://localhost:8080
tools/              development only: screenshot driver and play-test
vendor/makefun-game.ts   the kit's dossier library, unchanged
```

Nothing under `game/` loads over the network: the texture atlas is painted into a canvas
at boot, every sound is synthesised, and three.js is vendored. World generation is seeded
and the simulation is fixed-step, so the same seed and inputs replay the same island.

## Playing it locally

```
node serve.ts            # then open http://localhost:8080
node serve.ts --port 8090
```

Hand-in, outside the grader:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are staged scenes rendered from the game's own code:

```
node tools/shoot.mjs http://localhost:8080 20261128 screenshots
```

## License

MIT. See `LICENSE`.
