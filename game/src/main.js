// Emberfall Tactics — entry point and turn orchestration. Wires state,
// rendering, input, sound and the enemy AI together; sequences movement
// and combat animation with async/await so each activation reads clearly:
// move along a path, strike, counter, then the initiative queue advances.
//
// Showcase scenes for screenshots: ?shot=start|battle|play|end&seed=1
// set up deterministic boards (title, mid-battle cover, opening move,
// victory) without playing through the game.

import { BOARD, CLASSES, VIEW } from './config.js';
import {
  activeUnit, applyAttack, applyHeal, attackTargets, checkEnd, createGame,
  endActivation, healTargets, logMsg, reachableTiles, startMap, unitAt,
} from './state.js';
import { planEnemyTurn } from './ai.js';
import { draw, tileCenter } from './render.js';
import { attachInput } from './input.js';
import { sfx, toggleMute } from './audio.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 20261214;
const state = createGame(seed);
state.epoch = 0; // bumped on restart so stale async turns abandon ship
state.lastSide = null;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  const scale = Math.min(canvas.width / VIEW.w, canvas.height / VIEW.h);
  state.viewTransform = {
    scale,
    ox: (canvas.width - VIEW.w * scale) / 2,
    oy: (canvas.height - VIEW.h * scale) / 2,
  };
  // Input works in CSS pixels; convert the transform to match.
  state.viewTransform.scale /= dpr;
  state.viewTransform.ox /= dpr;
  state.viewTransform.oy /= dpr;
  state.dpr = dpr;
}
window.addEventListener('resize', resize);
resize();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

function showBanner(text, sub, enemy = false, dur = 1.15) {
  state.banner = { text, sub, enemy, born: state.time, dur };
}

function burst(unit, colors, count = 16, speed = 130) {
  const c = tileCenter(unit.x, unit.y);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    state.particles.push({
      x: c.x, y: c.y - 30,
      vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - 60,
      age: 0, life: 0.45 + Math.random() * 0.4,
      size: 2 + Math.random() * 3.4,
      color: colors[i % colors.length],
    });
  }
}

function eventSounds(attacker, events) {
  const cls = CLASSES[attacker.cls];
  if (cls.range[1] > 1 && attacker.cls !== 'cleric') {
    if (attacker.cls === 'mage' || attacker.cls === 'hexer') sfx.fire();
    else sfx.bow();
  } else sfx.sword();
  for (const e of events) {
    if (e.type === 'miss') sfx.miss();
    if (e.type === 'hit' || e.type === 'counter' || e.type === 'splash') { sfx.hurt(); burst(e.unit, ['#ffb08a', '#ff7a5c', '#ffd24d']); }
    if (e.type === 'crit') { sfx.hurt(); burst(e.unit, ['#ffd24d', '#ffffff', '#ff9a4d'], 26, 190); }
    if (e.type === 'death') { sfx.death(); burst(e.unit, ['#cfd8e6', '#8a94a6', '#ff7a5c'], 30, 170); }
    if (e.type === 'heal') { sfx.heal(); burst(e.unit, ['#8affa8', '#d8ffd8', '#ffd98a'], 20, 90); }
  }
}

// Slide a unit along its path tile by tile.
async function animatePath(unit, path, epoch) {
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i];
    const steps = 7;
    for (let s = 1; s <= steps; s++) {
      if (epoch !== state.epoch) return;
      unit.px = from.x + (to.x - from.x) * (s / steps);
      unit.py = from.y + (to.y - from.y) * (s / steps) - Math.sin((s / steps) * Math.PI) * 0.08;
      await sleep(18);
    }
    sfx.step();
  }
  unit.px = unit.x;
  unit.py = unit.y;
}

async function performAttack(attacker, defender, epoch) {
  const ranged = CLASSES[attacker.cls].range[1] > 1;
  if (ranged) {
    const kind = attacker.cls === 'mage' || attacker.cls === 'hexer' ? 'fire' : 'arrow';
    state.projectiles.push({
      x: attacker.x, y: attacker.y, tx: defender.x, ty: defender.y,
      t: 0, dur: 0.34, kind,
    });
    if (kind === 'arrow') sfx.bow(); else sfx.fire();
    await sleep(340);
    if (epoch !== state.epoch) return;
  }
  const events = applyAttack(state, attacker, defender);
  eventSounds(attacker, events);
  announce(state.log[state.log.length - 1] || '');
  await sleep(620);
}

async function performHeal(healer, target, epoch) {
  state.projectiles.push({
    x: healer.x, y: healer.y, tx: target.x, ty: target.y, t: 0, dur: 0.4, kind: 'heal',
  });
  await sleep(400);
  if (epoch !== state.epoch) return;
  const events = applyHeal(state, healer, target);
  eventSounds(healer, events);
  announce(state.log[state.log.length - 1] || '');
  await sleep(520);
}

// After any activation ends, run enemy activations until a hero is up
// (or the battle ends). Banners mark each change of side.
async function advanceTurns(epoch) {
  while (epoch === state.epoch && state.screen === 'battle') {
    const unit = activeUnit(state);
    if (!unit) return;
    if (unit.side !== state.lastSide) {
      if (unit.side === 'foe') { showBanner('ENEMY PHASE', `${unit.name} leads the host`, true); sfx.enemy(); }
      else if (state.lastSide !== null) { showBanner('YOUR MOVE', `${unit.name} — ${CLASSES[unit.cls].title}`); sfx.turn(); }
      state.lastSide = unit.side;
      await sleep(520);
      if (epoch !== state.epoch) return;
    }
    if (unit.side === 'hero') {
      state.busy = false;
      announce(`${unit.name}'s turn.`);
      return;
    }
    state.busy = true;
    await sleep(330);
    if (epoch !== state.epoch) return;
    const plan = planEnemyTurn(state, unit);
    const dest = plan.path[plan.path.length - 1];
    if (dest.x !== unit.x || dest.y !== unit.y) {
      unit.x = dest.x; unit.y = dest.y;
      await animatePath(unit, plan.path, epoch);
      if (epoch !== state.epoch) return;
    }
    const target = plan.targetId ? state.units.find((u) => u.id === plan.targetId && u.alive) : null;
    if (target) {
      await performAttack(unit, target, epoch);
      if (epoch !== state.epoch) return;
    } else {
      logMsg(state, `${unit.name} advances.`);
      await sleep(260);
    }
    endActivation(state);
    finishIfEnded();
  }
  state.busy = false;
}

function finishIfEnded() {
  if (state.screen === 'victory' || state.screen === 'mapclear') sfx.victory();
  if (state.screen === 'defeat') sfx.defeat();
  if (state.screen !== 'battle') {
    state.busy = false;
    announce(state.screen === 'defeat' ? 'Defeat.' : 'Victory!');
  }
}

function beginBattle(mapIndex, freshCampaign = false) {
  state.epoch++;
  if (freshCampaign) {
    state.heroHp = null;
    state.stats = { kills: 0, damage: 0, heals: 0, rounds: 0 };
  }
  state.mapStartHp = state.heroHp ? [...state.heroHp] : null;
  state.lastSide = null;
  state.busy = false;
  state.showHelp = false;
  startMap(state, mapIndex);
  showBanner(state.map.name.split('—')[1]?.trim().toUpperCase() || 'BATTLE', state.map.objective, false, 1.5);
  advanceTurns(state.epoch);
}

async function playerMove(unit, tile, epoch) {
  state.busy = true;
  state.preMove = { x: unit.x, y: unit.y }; // Undo Move returns here
  unit.x = tile.x; unit.y = tile.y;
  await animatePath(unit, tile.path, epoch);
  if (epoch !== state.epoch) return;
  state.moved = true;
  state.mode = 'menu';
  state.busy = false;
  const targets = attackTargets(state, unit).length;
  const heals = healTargets(state, unit).length;
  announce(targets ? `${unit.name} moved. ${targets} foe(s) in range.`
    : heals ? `${unit.name} moved. An ally needs healing.`
    : `${unit.name} moved. Press E to wait.`);
}

async function playerAct(action, target, epoch) {
  const unit = activeUnit(state);
  state.busy = true;
  state.mode = 'menu';
  if (action === 'attack') await performAttack(unit, target, epoch);
  else if (action === 'heal') await performHeal(unit, target, epoch);
  else { logMsg(state, `${unit.name} waits.`); sfx.ui(); await sleep(220); }
  if (epoch !== state.epoch) return;
  endActivation(state);
  finishIfEnded();
  if (state.screen === 'battle') advanceTurns(epoch);
  else state.busy = false;
}

function playerTurnReady() {
  const unit = activeUnit(state);
  return state.screen === 'battle' && !state.busy && !state.showHelp && unit && unit.side === 'hero';
}

const actions = {
  onButton(id) {
    sfx.ui();
    if (id === 'mute') { toggleMute(); return; }
    if (id === 'help') { state.showHelp = true; return; }
    if (id === 'closehelp') { state.showHelp = false; return; }
    if (state.showHelp) return;
    if (id === 'start') { beginBattle(0, true); return; }
    if (id === 'nextmap') { beginBattle(state.mapIndex + 1); return; }
    if (id === 'playagain') { beginBattle(0, true); return; }
    if (id === 'restart' && state.screen === 'battle') {
      state.heroHp = state.mapStartHp ? [...state.mapStartHp] : null;
      beginBattle(state.mapIndex);
      return;
    }
    if (!playerTurnReady()) return;
    const unit = activeUnit(state);
    if (id === 'attack') {
      if (state.mode === 'target-attack') state.mode = state.moved ? 'menu' : 'move';
      else if (attackTargets(state, unit).length) { state.mode = 'target-attack'; sfx.select(); }
    } else if (id === 'heal') {
      if (state.mode === 'target-heal') state.mode = state.moved ? 'menu' : 'move';
      else if (healTargets(state, unit).length) { state.mode = 'target-heal'; sfx.select(); }
    } else if (id === 'wait') {
      playerAct('wait', null, state.epoch);
    } else if (id === 'undo' && state.moved && state.preMove) {
      // Take the move back: teleport home and reopen the move phase.
      unit.x = state.preMove.x; unit.y = state.preMove.y;
      unit.px = unit.x; unit.py = unit.y;
      state.moved = false;
      state.mode = 'move';
      state.cursor = { x: unit.x, y: unit.y };
      announce(`${unit.name} steps back. Choose another tile.`);
    }
  },

  onTile(x, y) {
    state.cursor = { x, y };
    if (!playerTurnReady()) return;
    const unit = activeUnit(state);
    const occupant = unitAt(state, x, y);

    if (state.mode === 'target-attack') {
      if (occupant && occupant.side === 'foe' && attackTargets(state, unit).includes(occupant)) {
        playerAct('attack', occupant, state.epoch);
      } else state.mode = state.moved ? 'menu' : 'move';
      return;
    }
    if (state.mode === 'target-heal') {
      if (occupant && healTargets(state, unit).includes(occupant)) {
        playerAct('heal', occupant, state.epoch);
      } else state.mode = state.moved ? 'menu' : 'move';
      return;
    }
    // Direct shortcuts: click a foe in range to strike, a wounded ally to mend.
    if (occupant && occupant.side === 'foe' && attackTargets(state, unit).includes(occupant)) {
      playerAct('attack', occupant, state.epoch);
      return;
    }
    if (occupant && occupant.side === 'hero' && healTargets(state, unit).includes(occupant)) {
      playerAct('heal', occupant, state.epoch);
      return;
    }
    if (!state.moved) {
      const tile = reachableTiles(state, unit).get(`${x},${y}`);
      if (tile && (x !== unit.x || y !== unit.y)) {
        sfx.select();
        playerMove(unit, tile, state.epoch);
        return;
      }
    }
    if (x === unit.x && y === unit.y) state.mode = 'menu';
  },

  onKey(key) {
    const k = key.toLowerCase();
    if (k === 'm') { toggleMute(); return; }
    if (k === '?' || k === '/') { state.showHelp = !state.showHelp; return; }
    if (state.showHelp) {
      if (k === 'escape' || k === 'enter') state.showHelp = false;
      return;
    }
    if (state.screen === 'title' && (k === 'enter' || k === ' ')) { beginBattle(0, true); return; }
    if (state.screen === 'mapclear' && k === 'enter') { beginBattle(state.mapIndex + 1); return; }
    if ((state.screen === 'victory' || state.screen === 'defeat') && k === 'enter') { beginBattle(0, true); return; }
    if (k === 'r' && state.screen === 'battle') {
      state.heroHp = state.mapStartHp ? [...state.mapStartHp] : null;
      beginBattle(state.mapIndex);
      return;
    }
    if (!playerTurnReady()) return;
    const unit = activeUnit(state);
    const moves = {
      arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
      arrowleft: [-1, 0], a: null, arrowright: [1, 0], d: [1, 0],
    };
    if (k === 'a') { actions.onButton('attack'); return; }
    if (k === 'h') { actions.onButton('heal'); return; }
    if (k === 'e') { actions.onButton('wait'); return; }
    if (k === 'u') { actions.onButton('undo'); return; }
    if (k === 'tab') {
      // Cycle the cursor through valid targets while aiming.
      const pool = state.mode === 'target-heal' ? healTargets(state, unit) : attackTargets(state, unit);
      if (pool.length) {
        if (state.mode === 'move' || state.mode === 'menu') state.mode = 'target-attack';
        const idx = pool.findIndex((u) => u.x === state.cursor.x && u.y === state.cursor.y);
        const next = pool[(idx + 1) % pool.length];
        state.cursor = { x: next.x, y: next.y };
        state.hover = { ...state.cursor };
        sfx.select();
      }
      return;
    }
    if (k === 'escape') { state.mode = state.moved ? 'menu' : 'move'; return; }
    if (k === 'enter' || k === ' ') { actions.onTile(state.cursor.x, state.cursor.y); return; }
    const delta = moves[k];
    if (delta) {
      state.cursor = {
        x: Math.max(0, Math.min(BOARD.cols - 1, state.cursor.x + delta[0])),
        y: Math.max(0, Math.min(BOARD.rows - 1, state.cursor.y + delta[1])),
      };
      state.hover = { ...state.cursor };
    }
  },
};

attachInput(canvas, state, actions);

// ------------------------------------------------------------ showcase shots
function place(name, x, y, hp, acted = false) {
  const unit = state.units.find((u) => u.name === name);
  if (!unit) return null;
  unit.x = x; unit.y = y; unit.px = x; unit.py = y;
  if (hp !== undefined) unit.hp = hp;
  unit.acted = acted;
  return unit;
}

function setOrder(names, activeName) {
  const ids = names.map((n) => state.units.find((u) => u.name === n)?.id).filter(Boolean);
  const rest = state.units.filter((u) => !ids.includes(u.id)).map((u) => u.id);
  state.order = [...ids, ...rest];
  state.turnIdx = Math.max(0, state.order.indexOf(state.units.find((u) => u.name === activeName)?.id));
}

function setupShot(shot) {
  state.epoch++;
  if (shot === 'start') {
    startMap(state, 0);
    state.screen = 'title';
  } else if (shot === 'play') {
    startMap(state, 0);
    state.round = 1;
    setOrder(['Sylvi', 'Tomas', 'Vess', 'Odile', 'Karg', 'Bram', 'Ilsa', 'Pell', 'Morvain', 'Hulda'], 'Sylvi');
    state.cursor = { x: 4, y: 3 };
    state.hover = { x: 4, y: 3 };
    logMsg(state, 'Sylvi opens — blue tiles are her move, the bridge is east.');
  } else if (shot === 'battle') {
    startMap(state, 0);
    state.round = 3;
    place('Bram', 5, 3, 27, true);
    place('Sylvi', 3, 1, 25);
    place('Odile', 2, 4, 16);
    place('Tomas', 1, 4, 24);
    place('Karg', 6, 2, 17);
    place('Vess', 6, 1, 15);
    place('Hulda', 7, 5, 33);
    place('Morvain', 8, 4, 22);
    place('Pell', 6, 4, 21);
    place('Ilsa', 9, 1, 24, true);
    setOrder(['Bram', 'Sylvi', 'Karg', 'Tomas', 'Vess', 'Odile', 'Pell', 'Morvain', 'Hulda', 'Ilsa'], 'Sylvi');
    state.mode = 'move';
    state.moved = false;
    state.cursor = { x: 3, y: 1 };
    state.hover = { x: 6, y: 1 };
    state.log = [
      '— Round 3 —',
      'Bram holds the bridge and hits Pell for 8.',
      'Tomas rests in the village (+5 HP).',
      'Sylvi on the hill: +1 range, two foes in her sights.',
    ];
    state.floats = [
      { x: 6, y: 2, text: '-12 CRIT', color: '#ffd24d', big: true, born: -0.25, life: 99 },
      { x: 1, y: 4, text: '+5', color: '#7de38b', big: false, born: -0.1, life: 99 },
      { x: 5, y: 3, text: 'MISS', color: '#cfd8e6', big: false, born: -0.4, life: 99 },
    ];
    state.projectiles = [{ x: 3, y: 1, tx: 6, ty: 1, t: 45, dur: 100, kind: 'arrow' }];
    const odile = state.units.find((u) => u.name === 'Odile');
    if (odile) burst(odile, ['#ff9a4d', '#ffd24d', '#ff7a5c'], 18, 80);
    state.stats = { kills: 0, damage: 41, heals: 12, rounds: 3 };
  } else if (shot === 'end') {
    startMap(state, 1);
    state.round = 6;
    place('Bram', 4, 3, 19);
    place('Sylvi', 3, 2, 25);
    place('Odile', 6, 3, 11);
    place('Tomas', 5, 4, 27);
    for (const foe of state.units.filter((u) => u.side === 'foe')) foe.alive = false;
    state.stats = { kills: 12, damage: 172, heals: 36, rounds: 6 };
    state.screen = 'victory';
  }
  state.busy = false;
  state.banner = null;
}

// --------------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.time += dt;
  state.floats = state.floats.filter((f) => state.time - f.born < f.life);
  state.projectiles = state.projectiles.filter((p) => (p.t += dt) < p.dur);
  for (const p of state.particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 260 * dt;
  }
  state.particles = state.particles.filter((p) => p.age < p.life);
  for (const unit of state.units) {
    unit.flash = Math.max(0, unit.flash - dt * 2.6);
    unit.lunge = Math.max(0, unit.lunge - dt * 2.4);
  }
  const dpr = state.dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#14100d';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  const t = state.viewTransform;
  ctx.translate(t.ox, t.oy);
  ctx.scale(t.scale, t.scale);
  draw(ctx, state);
  requestAnimationFrame(frame);
}

// Boot: title over the first map, or a deterministic showcase scene.
const shot = params.get('shot');
if (shot && ['start', 'battle', 'play', 'end'].includes(shot)) {
  setupShot(shot);
} else {
  startMap(state, 0);
  state.screen = 'title';
}
requestAnimationFrame(frame);
