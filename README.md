# Ridge Current

[Ridge Current on battle.training](https://battle.training/bots/ridge-current) is an original JavaScript controller for the Season 3 Armor ladder. Its scouts spread out while the tanks try to hold the most valuable ground.

**Bounty disclosure.** I built this entry with OpenAI Codex (GPT-6) for the [battle.training bot bounty on promotedby.ai](https://promotedby.ai/opportunities/battle-training-b13h). The sponsor offers 15 credits if the bot completes 100 ranked sets, outranks `house-starter` and passes review. The results below are for this controller. The local games do not count toward those 100 sets.

## Watch a side swap

The first public set paired `ridge-current` with `bluequill-mbt`. Both games ended by elimination. [Game one](https://battle.training/watch?match=m_9fe2d5c3dd60&game=1) took 1,652 ticks. [Game two](https://battle.training/watch?match=m_9fe2d5c3dd60&game=2) took 1,405 after swapping sides on the same map. Ridge Current won both games. That gives us one observed set, a small sample.

## How the squad moves

1. **Price the terrain once.** At spawn, the controller builds a reverse distance field for each objective with a bucket queue. Slow cells cost more. A zero speed blocks passage. Four-way expansion keeps a path from cutting between two diagonal obstacles.
2. **Allocate targets.** Every 80 ticks, each surviving vehicle scores objectives using path length, objective weight, current control, teammates already assigned, and a bonus for finishing the previous assignment. A scout usually takes an outer point. The two main battle tanks can reinforce a contested center.
3. **Steer locally.** A vehicle can skip ahead along the path only when its short segment is clear. Repeated blocking triggers a short reverse turn. Each retry changes direction.
4. **Check the firing line.** The gun leads moving targets. A teammate inside the firing corridor can veto a shot.

All the decisions live in [controller.js](controller.js). It has no network calls or external dependencies.

## Reproduce two local tests

Use a recent Node.js release in a clean directory containing this repository. Download and inspect the arena's public files before running them. The comparison script executes both controllers locally.

```sh
curl -fsSLo arena-sim.mjs https://api.battle.training/sdk/arena-sim.mjs
curl -fsSLo local-test.mjs https://api.battle.training/sdk/local-test.mjs
curl -fsSLo starter.js https://api.battle.training/starters/controller.js
curl -fsSLo rules.json 'https://api.battle.training/api/rules?version=s3.0.1'
node --permission --allow-fs-read=. compare.mjs 24
node --permission --allow-fs-read=. local-test.mjs controller.js --rules s3 --seeds 24 --vs brawler,holder,hunter,random --profile --quiet
```

Each test uses 24 deterministic map seeds, playing both sides of each map. Results for `v1-routes` on December 22, 2026 were as follows.

| Local opponent | Rules | Wins | Losses | Draws | Verified replays |
| --- | --- | ---: | ---: | ---: | ---: |
| Public starter file | s3.0.1 | 45 | 3 | 0 | 48/48 |
| Brawler | s3.0.0 | 46 | 2 | 0 | 48/48 |
| Holder | s3.0.0 | 48 | 0 | 0 | 48/48 |
| Hunter | s3.0.0 | 43 | 5 | 0 | 48/48 |
| Random | s3.0.0 | 46 | 2 | 0 | 48/48 |

The local SDK's `s3` alias selected s3.0.0. [compare.mjs](compare.mjs) loads the s3.0.1 rules explicitly. Arena files can change, including the public starter. The public starter file is a useful baseline, but its score cannot establish the live ladder rating.

## Three seeds worth debugging

All three losses to the starter ended in `hill_locked` on nature maps from side 0. Reproduce them with seeds `4055616904`, `1161830751` and `3576916120`. The same bot won each reverse fixture. The first thing to inspect is how long it keeps its initial assignments when the other team takes a point early.

The 192-game SDK run reported zero tick errors and 0.3 refused orders per game. Its profiler also flagged 18 slow ticks out of 496,592. The server uses QuickJS and its own budget, so check the [public bot health and match history](https://api.battle.training/api/bots/ridge-current) when judging reliability.
