// Emberfall Tactics — game state and rules. Pure logic, no drawing: the
// renderer reads this state, input and the enemy AI mutate it through the
// functions below. Turns run on an initiative queue (fastest unit first,
// shown in the top bar); each unit moves once and acts once per round.

import { BOARD, CLASSES, COMBAT, HEROES, MAPS, TERRAIN } from './config.js';

// Deterministic RNG (mulberry32) so ?seed= makes a battle reproducible.
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let nextId = 1;
function makeUnit(spec, side, x, y) {
  const c = CLASSES[spec.cls];
  return {
    id: nextId++, side, cls: spec.cls, name: spec.name,
    color: spec.color, trim: spec.trim, skin: spec.skin, hair: spec.hair,
    x, y, px: x, py: y, // px/py: smoothed render position, in tile units
    hp: c.hp, maxHp: c.hp, alive: true, acted: false,
    flash: 0, lunge: 0, lungeDir: [0, 0], bob: Math.random() * Math.PI * 2,
  };
}

export function createGame(seed) {
  return {
    screen: 'title', // title | battle | mapclear | victory | defeat
    seed, rng: makeRng(seed),
    mapIndex: 0, map: MAPS[0], units: [], order: [], turnIdx: 0, round: 1,
    mode: 'move', // move | menu | target-attack | target-heal (player input)
    moved: false, cursor: { x: 1, y: 3 }, hover: null, hoverButton: null,
    log: [], floats: [], projectiles: [], particles: [], buttons: [],
    banner: null, busy: false, showHelp: false, time: 0,
    stats: { kills: 0, damage: 0, heals: 0, rounds: 0 },
    heroHp: null, // carried between maps
  };
}

export function startMap(state, mapIndex) {
  state.mapIndex = mapIndex;
  state.map = MAPS[mapIndex];
  state.units = [];
  state.map.heroes.forEach(([x, y], i) => {
    const hero = makeUnit(HEROES[i], 'hero', x, y);
    // Between maps the party rests: survivors heal fully, the fallen
    // are carried back at half strength.
    if (state.heroHp) {
      hero.hp = state.heroHp[i] > 0 ? hero.maxHp : Math.ceil(hero.maxHp / 2);
    }
    state.units.push(hero);
  });
  for (const foe of state.map.foes) state.units.push(makeUnit(foe, 'foe', foe.x, foe.y));
  state.round = 1;
  state.log = [];
  state.floats = []; state.projectiles = []; state.particles = [];
  state.screen = 'battle';
  buildOrder(state);
  logMsg(state, `${state.map.name}. ${state.map.objective}`);
  beginActivation(state);
}

function buildOrder(state) {
  state.order = state.units.filter((u) => u.alive)
    .sort((a, b) => (CLASSES[b.cls].spd - CLASSES[a.cls].spd) || (a.side === b.side ? a.id - b.id : a.side === 'hero' ? -1 : 1))
    .map((u) => u.id);
  state.turnIdx = 0;
  for (const u of state.units) u.acted = false;
}

export const unitById = (state, id) => state.units.find((u) => u.id === id) || null;
export const activeUnit = (state) => unitById(state, state.order[state.turnIdx]);
export const livingHeroes = (state) => state.units.filter((u) => u.side === 'hero' && u.alive);
export const livingFoes = (state) => state.units.filter((u) => u.side === 'foe' && u.alive);
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < BOARD.cols && y < BOARD.rows;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

export function terrainAt(state, x, y) {
  if (!inBounds(x, y)) return TERRAIN['M'];
  return TERRAIN[state.map.rows[y][x]] || TERRAIN['.'];
}

export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

// Attack range from the unit's current tile; a hill stretches ranged weapons.
export function effectiveRange(state, unit) {
  const c = CLASSES[unit.cls];
  const bonus = c.ranged ? terrainAt(state, unit.x, unit.y).rangeUp : 0;
  return [c.range[0], c.range[1] + bonus];
}

export function inRange(state, unit, x, y) {
  const [min, max] = effectiveRange(state, unit);
  const d = manhattan(unit.x, unit.y, x, y);
  return d >= min && d <= max;
}

// Dijkstra over terrain costs. Enemy-occupied tiles block passage entirely;
// ally tiles may be passed through but not stopped on. Returns a Map keyed
// "x,y" -> {x, y, cost, path:[{x,y}...]} including the start tile.
export function reachableTiles(state, unit) {
  const budget = CLASSES[unit.cls].move;
  const best = new Map();
  const key = (x, y) => `${x},${y}`;
  best.set(key(unit.x, unit.y), { x: unit.x, y: unit.y, cost: 0, path: [{ x: unit.x, y: unit.y }] });
  const queue = [best.get(key(unit.x, unit.y))];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const step = terrainAt(state, nx, ny).moveCost;
      if (!Number.isFinite(step)) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.side !== unit.side) continue;
      const cost = cur.cost + step;
      if (cost > budget) continue;
      const prev = best.get(key(nx, ny));
      if (prev && prev.cost <= cost) continue;
      const node = { x: nx, y: ny, cost, path: [...cur.path, { x: nx, y: ny }] };
      best.set(key(nx, ny), node);
      queue.push(node);
    }
  }
  // Cannot end a move on top of an ally.
  for (const [k, node] of best) {
    const occupant = unitAt(state, node.x, node.y);
    if (occupant && occupant.id !== unit.id) best.delete(k);
  }
  return best;
}

export function attackTargets(state, unit) {
  return state.units.filter((u) => u.alive && u.side !== unit.side && inRange(state, unit, u.x, u.y));
}

export function healTargets(state, unit) {
  if (!CLASSES[unit.cls].heal) return [];
  return state.units.filter((u) => u.alive && u.side === unit.side && u.hp < u.maxHp
    && manhattan(unit.x, unit.y, u.x, u.y) <= 2);
}

export function hitChance(state, attacker, defender) {
  let chance = COMBAT.baseHit - terrainAt(state, defender.x, defender.y).cover;
  if (terrainAt(state, attacker.x, attacker.y).id === 'hill') chance += COMBAT.hillHitBonus;
  return Math.max(35, Math.min(98, chance));
}

export function damagePreview(state, attacker, defender, scale = 1) {
  const raw = CLASSES[attacker.cls].atk - CLASSES[defender.cls].def
    - terrainAt(state, defender.x, defender.y).defense;
  return Math.max(COMBAT.minDamage, Math.round(raw * scale));
}

export function logMsg(state, text) {
  state.log.push(text);
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

export function addFloat(state, x, y, text, color, big = false) {
  state.floats.push({ x, y, text, color, big, born: state.time, life: 1.25 });
}

function hurt(state, unit, amount, events, kind) {
  unit.hp = Math.max(0, unit.hp - amount);
  unit.flash = 1;
  addFloat(state, unit.x, unit.y, `-${amount}`, kind === 'crit' ? '#ffd24d' : '#ff7a5c', kind === 'crit');
  events.push({ type: kind, unit, amount });
  if (unit.hp <= 0 && unit.alive) {
    unit.alive = false;
    if (unit.side === 'foe') state.stats.kills++;
    logMsg(state, `${unit.name} falls!`);
    events.push({ type: 'death', unit });
  }
}

// Resolve one attack (plus splash and a possible counterattack). Returns an
// event list the caller turns into sound and particles; hit points and the
// log are already updated.
export function applyAttack(state, attacker, defender) {
  const events = [];
  const cls = CLASSES[attacker.cls];
  attacker.lunge = 1;
  attacker.lungeDir = [Math.sign(defender.x - attacker.x), Math.sign(defender.y - attacker.y)];
  const chance = hitChance(state, attacker, defender);
  const roll = state.rng() * 100;
  if (roll > chance) {
    addFloat(state, defender.x, defender.y, 'MISS', '#cfd8e6');
    logMsg(state, `${attacker.name} attacks ${defender.name} — miss (${chance}%).`);
    events.push({ type: 'miss', unit: defender });
  } else {
    const crit = state.rng() * 100 < COMBAT.critChance;
    const dmg = Math.round(damagePreview(state, attacker, defender) * (crit ? COMBAT.critMultiplier : 1));
    if (attacker.side === 'hero') state.stats.damage += dmg;
    logMsg(state, `${attacker.name} hits ${defender.name} for ${dmg}${crit ? ' — CRITICAL!' : ''}.`);
    hurt(state, defender, dmg, events, crit ? 'crit' : 'hit');
    if (cls.splash) {
      for (const other of state.units) {
        if (!other.alive || other.side === attacker.side || other.id === defender.id) continue;
        if (manhattan(other.x, other.y, defender.x, defender.y) !== 1) continue;
        const splash = damagePreview(state, attacker, other, cls.splash);
        logMsg(state, `Embers splash onto ${other.name} for ${splash}.`);
        hurt(state, other, splash, events, 'splash');
      }
    }
  }
  // Counterattack: a surviving defender strikes back at reduced strength
  // if the attacker stands inside the defender's own range.
  if (defender.alive && inRange(state, defender, attacker.x, attacker.y)) {
    const counterChance = hitChance(state, defender, attacker);
    if (state.rng() * 100 <= counterChance) {
      const dmg = damagePreview(state, defender, attacker, COMBAT.counterScale);
      logMsg(state, `${defender.name} counters ${attacker.name} for ${dmg}.`);
      defender.lunge = 1;
      defender.lungeDir = [Math.sign(attacker.x - defender.x), Math.sign(attacker.y - defender.y)];
      hurt(state, attacker, dmg, events, 'counter');
    } else {
      addFloat(state, attacker.x, attacker.y, 'MISS', '#cfd8e6');
      logMsg(state, `${defender.name}'s counter misses.`);
      events.push({ type: 'miss', unit: attacker });
    }
  }
  return events;
}

export function applyHeal(state, healer, target) {
  const amount = Math.min(CLASSES[healer.cls].heal, target.maxHp - target.hp);
  target.hp += amount;
  state.stats.heals += amount;
  addFloat(state, target.x, target.y, `+${amount}`, '#7de38b', true);
  logMsg(state, `${healer.name} mends ${target.name} for ${amount} HP.`);
  return [{ type: 'heal', unit: target, amount }];
}

// Returns 'mapclear' | 'victory' | 'defeat' | null and sets the screen.
export function checkEnd(state) {
  if (livingHeroes(state).length === 0) {
    state.screen = 'defeat';
    return 'defeat';
  }
  if (livingFoes(state).length === 0) {
    state.heroHp = state.units.filter((u) => u.side === 'hero').map((u) => u.hp);
    state.screen = state.mapIndex + 1 < MAPS.length ? 'mapclear' : 'victory';
    return state.screen;
  }
  return null;
}

// Start the current unit's activation: village rest, fresh move/action.
export function beginActivation(state) {
  const unit = activeUnit(state);
  state.moved = false;
  state.mode = 'move';
  if (!unit) return;
  state.cursor = { x: unit.x, y: unit.y };
  const rest = terrainAt(state, unit.x, unit.y).heal;
  if (rest && unit.hp < unit.maxHp) {
    const amount = Math.min(rest, unit.maxHp - unit.hp);
    unit.hp += amount;
    addFloat(state, unit.x, unit.y, `+${amount}`, '#7de38b');
    logMsg(state, `${unit.name} rests in the village (+${amount} HP).`);
  }
}

// Finish the active unit and advance the initiative queue, wrapping into a
// new round (fresh order, so speed still decides who opens) when needed.
export function endActivation(state) {
  const unit = activeUnit(state);
  if (unit) unit.acted = true;
  if (checkEnd(state)) return;
  for (let guard = 0; guard < 64; guard++) {
    state.turnIdx++;
    if (state.turnIdx >= state.order.length) {
      state.round++;
      state.stats.rounds = state.round;
      buildOrder(state);
      logMsg(state, `— Round ${state.round} —`);
    }
    const next = activeUnit(state);
    if (next && next.alive && !next.acted) {
      beginActivation(state);
      return;
    }
  }
}
