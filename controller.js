// Ridge Current | Original Armor controller for battle.training Season 3.
// Author: Ridgefield Tools (OpenAI Codex). No dependencies or network calls.
(() => {
  "use strict";
  const Q = 65536, RAD = Math.PI / 2048;
  const angle = (x, y) => Math.round(Math.atan2(y, x) / RAD) & 4095;
  const delta = (a, b) => ((a - b + 2048) & 4095) - 2048;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const d2 = (a, b) => ((a.x - b.x) / Q) ** 2 + ((a.y - b.y) / Q) ** 2;
  let W, H, cost, terrain, rules, points, fields, enemySpawn, focus, plans;

  // A bucket queue builds weighted paths from each goal once per game. Only
  // cardinal transitions enter the field, so a corner cannot join two roads.
  function field(goal) {
    const n = W * H, dist = new Int32Array(n), next = new Int32Array(n);
    dist.fill(1e8);
    next.fill(-1);
    const bins = [];
    let count = 0;
    const gx = goal.x / Q, gy = goal.y / Q;
    let root = -1, best = Infinity;
    for (let y = Math.max(0, Math.floor(gy) - 6); y <= Math.min(H - 1, Math.floor(gy) + 6); y++) {
      for (let x = Math.max(0, Math.floor(gx) - 6); x <= Math.min(W - 1, Math.floor(gx) + 6); x++) {
        const i = x + W * y, ds = (x + .5 - gx) ** 2 + (y + .5 - gy) ** 2;
        if (cost[i] && ds < best) { root = i; best = ds; }
      }
    }
    if (root < 0) return {dist, next};
    bins[0] = [root]; dist[root] = 0; count++;
    function add(i, j, t) {
      if (!cost[j] || dist[j] <= t) return;
      const v = t + cost[j] + cost[i];
      if (v >= dist[j]) return;
      next[j] = i; dist[j] = v;
      if (!bins[v]) bins[v] = [];
      bins[v].push(j); count++;
    }
    for (let t = 0; count; t++) {
      const bucket = bins[t];
      if (!bucket) continue;
      while (bucket.length) {
        const i = bucket.pop(); count--;
        if (dist[i] !== t) continue;
        const x = i % W;
        if (x) add(i, i - 1, t);
        if (x + 1 < W) add(i, i + 1, t);
        if (i >= W) add(i, i - W, t);
        if (i + W < n) add(i, i + W, t);
      }
      bins[t] = null;
    }
    return {dist, next};
  }

  const index = u => Math.floor(u.y / Q) * W + Math.floor(u.x / Q);
  function clear(x, y, tx, ty) {
    const dx = tx - x, dy = ty - y;
    const steps = Math.ceil(5 * Math.max(Math.abs(dx), Math.abs(dy)));
    for (let k = 1; k <= steps; k++) {
      const a = x + dx * k / steps, b = y + dy * k / steps;
      if (a < 0 || a >= W || b < 0 || b >= H || !cost[Math.floor(a) + W * Math.floor(b)]) return false;
    }
    return true;
  }
  function waypoint(u, p) {
    const x = u.x / Q, y = u.y / Q;
    let i = index(u), tx = x, ty = y;
    for (let k = 0; k < 6; k++) {
      i = fields[p.goal].next[i];
      if (i == null || i < 0) break;
      const a = i % W + .5, b = Math.floor(i / W) + .5;
      if (k && !clear(x, y, a, b)) break;
      tx = a; ty = b;
    }
    return [tx - x, ty - y];
  }
  function assign(o) {
    const alive = o.units.filter(u => u.alive);
    const claimed = points.map(() => 0);
    const ordered = alive.slice().sort((a,b) => {
      const f = u => (u.kind === 'scout' ? 1 : 0) - (d2(u,points[plans[u.id].goal]) < 12 ? 2 : 0);
      return f(a) - f(b) || a.id - b.id;
    });
    for (const u of ordered) {
      const p = plans[u.id], at = index(u);
      let high = -Infinity, chosen = p.goal;
      for (let k = 0; k < points.length; k++) {
        const obj = o.objectives[k];
        if (fields[k].dist[at] > 1e7) continue;
        const path = fields[k].dist[at] / 16, centre = k === focus;
        const enemy = obj.owner !== null && obj.owner !== o.side;
        let value = 9 * obj.weight - .25 * path - 23 * claimed[k];
        if (u.kind === 'scout') value += centre ? -25 : 12;
        else if (centre) value += points.length === 3 ? 12 : 0;
        if (k === p.goal) value += 7;
        if (d2(u,obj) < (obj.radius / Q) ** 2) value += 12;
        if (enemy && !claimed[k]) value += 5;
        if (obj.state === 'contested' && u.kind === 'mbt') value += 6;
        if (alive.length === 1) value += 10 * obj.weight;
        if (value > high) { high = value; chosen = k; }
      }
      if (chosen !== p.goal) p.pathAt = -1;
      p.goal = chosen;
      p.slot = claimed[chosen]++;
    }
  }
  function navigate(o, u, p, order, friends) {
    if (!o.canMove) return;
    const goal = points[p.goal], stats = rules.units[u.kind];
    const dist = Math.sqrt(d2(goal,u)), radius = goal.radius / Q;
    const x = u.x / Q, y = u.y / Q;
    const shell = o.incoming.find(s => d2(s,u) < 15);
    p.stuck = u.blocked ? Math.min(24,p.stuck + 2) : Math.max(0,p.stuck - 1);
    if (p.stuck >= 9 && o.tick > p.recover + 10) {
      p.recover = o.tick + 15;
      p.side = -p.side;
      p.pathAt = -1; p.stuck = 0;
    }
    if (o.tick < p.recover) {
      order.steer = p.side * Q;
      order.throttle = -Q;
      return;
    }
    const braking = (u.speed / Q) ** 2 / (2 * stats.accel / Q);
    let dx, dy;
    if (shell) {
      dx = (u.x - shell.x) / Q; dy = (u.y - shell.y) / Q;
      if (dx * dx + dy * dy < .06) { dx = Math.cos(u.heading * RAD); dy = Math.sin(u.heading * RAD); }
      p.pathAt = -1;
    } else if (dist <= radius * .65 || (dist <= radius * .91 && p.slot > 0)) {
      // Face the next contact while standing still inside the scoring circle.
      const desired = p.threat || enemySpawn;
      const spin = delta(angle(desired.x - u.x, desired.y - u.y), u.heading);
      order.steer = Math.abs(spin) > 48 ? (spin < 0 ? -Q : Q) : 0;
      return;
    } else {
      const tile = index(u);
      if (p.pathAt !== tile || o.tick - p.planned > 8 || u.blocked) {
        const v = waypoint(u,p);
        p.tx = x + v[0]; p.ty = y + v[1]; p.planned = o.tick; p.pathAt = tile;
      }
      dx = p.tx - x; dy = p.ty - y;
      for (const a of friends) {
        if (a.id === u.id) continue;
        const fx = (a.x - u.x)/Q, fy = (a.y - u.y)/Q, r = fx*fx + fy*fy;
        if (r > 8 || r < .001 || fx*dx + fy*dy < 0) continue;
        const side = (fx*dy - fy*dx >= 0 ? -1 : 1);
        const nx = x + side*fy, ny = y - side*fx;
        if (clear(x,y,nx,ny)) {
          const push = side * (8 - r) * .22;
          dx += fy * push; dy -= fx * push;
        }
      }
    }
    const err = delta(angle(dx,dy),u.heading);
    order.steer = Math.round(Q * clamp(err / stats.turnRate, -1, 1));
    if (shell && Math.abs(err) > 1300) { order.throttle = -Q; return; }
    let throttle = Math.abs(err) > 800 ? 0 : Math.abs(err) > 340 ? .46 : 1;
    if (!shell && dist < radius * .63 + braking + .4) throttle = Math.min(.23, throttle);
    if (u.speed > 0 && !clear(x,y,x+Math.cos(u.heading*RAD)*.38,y+Math.sin(u.heading*RAD)*.38)) {
      throttle = 0;
      if (Math.abs(err) < 45) order.steer = p.side * Q;
    }
    order.throttle = Math.round(throttle * Q);
  }

  function aim(o,u,p,order,friends) {
    const gun = rules.units[u.kind].gun, range = gun.maxRange / Q;
    let best = Infinity, target, dist;
    for (const c of o.contacts) {
      if (c.kind === 'drone' && !gun.antiAir) continue;
      const d = Math.sqrt(d2(c,u));
      if (d > range + 11) continue;
      const score = d + 10 * c.hpFrac / Q + (d > range ? 18 : 0)
        - (c.seenBy.includes(u.id) ? 9 : 0) - (c.kind === 'mbt' ? 4 : 0)
        - (p.threat && c.id === p.threat.id ? 1.7 : 0);
      if (score < best) { target = c; best = score; dist = d; }
    }
    if (!target) {
      if (o.tick - p.seen > 50) p.threat = null;
      const face = p.threat || enemySpawn;
      order.aimAt = [face.x,face.y]; return;
    }
    p.threat = target; p.seen = o.tick;
    const lead = dist * Q / gun.shellSpeed;
    const ax = clamp(Math.round(target.x + target.speed * Math.cos(target.heading * RAD) * lead),0,W*Q-1);
    const ay = clamp(Math.round(target.y + target.speed * Math.sin(target.heading * RAD) * lead),0,H*Q-1);
    order.aimAt = [ax,ay];
    if (u.reload || u.ammo === 0 || !o.canMove || dist > range + .2) return;
    const dx = (ax-u.x)/Q, dy=(ay-u.y)/Q, norm = dx*dx+dy*dy;
    if (Math.abs(delta(angle(dx,dy),u.turret)) > gun.aimTolerance) return;
    for (const other of friends) {
      if (other.id === u.id) continue;
      const a = (other.x-u.x)/Q, b = (other.y-u.y)/Q;
      const along = a*dx+b*dy;
      if (along > 0 && along < norm && (a*dy-b*dx)**2 < norm * .68) return;
    }
    order.fire = [ax,ay];
  }
  globalThis.controller = {
    draft(h) { return ['mbt','mbt','scout','scout']; },
    hello(h) {
      rules = h.rules; W = h.map.width; H = h.map.height; terrain = h.map.terrain;
      points = h.objectives;
      const e = h.map.spawns[1-h.side]; enemySpawn = {x:e[0]*Q,y:e[1]*Q};
      cost = new Uint8Array(W*H);
      for (let i=0;i<cost.length;i++) {
        const v = rules.terrainSpeed[terrain[i]];
        cost[i] = v > 0 ? Math.max(1,Math.round(8*Q/v)) : 0;
      }
      fields = points.map(field);
      let least = Infinity;
      focus = -1;
      if (points.length >= 3) for (let k=0;k<points.length;k++) {
        const d = d2(points[k],{x:W*Q/2,y:H*Q/2});
        if (d < least) { least = d; focus = k; }
      }
      plans = {};
      for (const u of h.units) {
        const nearest = fields.map(f=>f.dist[index(u)]);
        plans[u.id] = {goal:nearest.indexOf(Math.min(...nearest)),pathAt:-1,planned:-1,
          recover:-40,stuck:0,side:u.id%2?1:-1,seen:-100,threat:null,slot:0};
      }
    },
    tick(o) {
      if (o.tick < 2 || o.tick % 80 === 0) assign(o);
      const friends = o.units.filter(u=>u.alive);
      return {units:friends.map(u=>{
        const p = plans[u.id], order = {id:u.id};
        aim(o,u,p,order,friends);
        navigate(o,u,p,order,friends);
        return order;
      })};
    }
  };
})();
