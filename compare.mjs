import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {runMatch, verifyReplay, urbanFamilyFor} from "./arena-sim.mjs";

// Put reviewed copies of the simulator, the public starter and the S3.0.1
// rules alongside this script. This test never calls the live ladder.
const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
const {rules} = JSON.parse(read("rules.json"));
if (rules.version !== "s3.0.1") throw Error("Expected s3.0.1");
const scripts = [read("controller.js"), read("starter.js")];
const load = source => {
  const context = {};
  runInNewContext(source, context);
  const bot = context.controller;
  let problem;
  const checked = {};
  for (const name of ["hello", "draft", "tick"]) {
    if (bot[name]) checked[name] = data => {
      try {
        const out = bot[name](data);
        if (name === "tick") return {tick:data.tick, units:out?.units ?? []};
        return out;
      } catch (err) {
        problem ??= err;
        throw err;
      }
    };
  }
  checked.check = () => { if (problem) throw problem; };
  return checked;
};
const sets = Number(process.argv[2] ?? 24);
if (!Number.isInteger(sets) || sets < 1 || sets > 1000) throw Error("Supply 1–1000 seeds");
const table = Object.create(null);
let verified = 0;
for (let k=1; k<=sets; k++) {
  const seed = Math.imul(k, 2654435761) >>> 0;
  const family = urbanFamilyFor(seed, rules.urban.families);
  const row = table[family] ??= {wins:0, losses:0, draws:0};
  for (const side of [0,1]) {
    const a = load(scripts[side]), b = load(scripts[1-side]);
    const {final, replay} = runMatch(seed, a, b, {rules});
    a.check();
    b.check();
    const result = verifyReplay(replay, {rules});
    if (!result.ok) throw Error("Replay mismatch on seed " + seed);
    verified++;
    const outcome = final.winner === side ? "wins" : final.winner === 1-side ? "losses" : "draws";
    row[outcome]++;
    if (outcome !== "wins") console.log({seed, family, side, outcome, reason:final.reason});
  }
}
console.table(table);
console.log(verified, "games verified on", rules.version);
