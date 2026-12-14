// Emberfall Tactics — all canvas drawing: terrain, hand-drawn unit figures,
// initiative bar, side panel with the action menu, banners and overlays.
// The renderer also registers clickable button rectangles into state.buttons
// each frame, which input.js hit-tests.

import { BOARD, CLASSES, COMBAT, PANEL, TERRAIN_HELP, VIEW } from './config.js';
import {
  activeUnit, attackTargets, damagePreview, effectiveRange, healTargets,
  hitChance, inRange, livingFoes, livingHeroes, reachableTiles, terrainAt, unitAt,
} from './state.js';
import { isMuted } from './audio.js';

export const tileCenter = (x, y) => ({
  x: BOARD.x + x * BOARD.tile + BOARD.tile / 2,
  y: BOARD.y + y * BOARD.tile + BOARD.tile / 2,
});

export function pxToTile(px, py) {
  const x = Math.floor((px - BOARD.x) / BOARD.tile);
  const y = Math.floor((py - BOARD.y) / BOARD.tile);
  return x >= 0 && y >= 0 && x < BOARD.cols && y < BOARD.rows ? { x, y } : null;
}

const INK = '#f3e9d2';
const DIM = '#b8a888';
const GOLD = '#e8b34d';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function hash(a, b, c) {
  let h = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

function text(ctx, str, x, y, { size = 15, color = INK, align = 'left', weight = 600, font = 'Georgia, serif' } = {}) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function panelBox(ctx, x, y, w, h, fill = 'rgba(38,28,20,0.92)') {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  rr(ctx, x, y, w, h, 12);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
  rr(ctx, x, y, w, h, 12);
  ctx.strokeStyle = 'rgba(232,179,77,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function addButton(state, id, x, y, w, h, label, enabled = true, accent = false) {
  state.buttons.push({ id, x, y, w, h, label, enabled });
  return { x, y, w, h, enabled, accent, label, id };
}

function drawButton(ctx, state, btn) {
  const hovered = state.hoverButton === btn.id && btn.enabled;
  const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
  if (!btn.enabled) { grad.addColorStop(0, '#3a332b'); grad.addColorStop(1, '#2c2620'); }
  else if (btn.accent) { grad.addColorStop(0, hovered ? '#f2c464' : '#e0a83e'); grad.addColorStop(1, hovered ? '#c98a26' : '#b57a1e'); }
  else { grad.addColorStop(0, hovered ? '#5a4630' : '#4a3826'); grad.addColorStop(1, hovered ? '#46341f' : '#382a1c'); }
  rr(ctx, btn.x, btn.y, btn.w, btn.h, 9);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = btn.enabled ? 'rgba(255,220,150,0.65)' : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(ctx, btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1, {
    size: btn.h > 44 ? 19 : 15.5,
    color: !btn.enabled ? '#8a7c66' : btn.accent ? '#2b1c08' : INK,
    align: 'center', weight: 700,
  });
}

// ------------------------------------------------------------------ terrain
function drawTile(ctx, state, x, y) {
  const px = BOARD.x + x * BOARD.tile;
  const py = BOARD.y + y * BOARD.tile;
  const t = BOARD.tile;
  const terrain = terrainAt(state, x, y);
  const checker = (x + y) % 2 === 0;
  let top, bottom;
  switch (terrain.id) {
    case 'forest': top = checker ? '#3d6b35' : '#37622f'; bottom = '#2a4d24'; break;
    case 'hill': top = checker ? '#a8894f' : '#9d7f47'; bottom = '#7d6234'; break;
    case 'river': top = '#2e6b9e'; bottom = '#1d4d78'; break;
    case 'bridge': top = '#2e6b9e'; bottom = '#1d4d78'; break;
    case 'village': top = checker ? '#7fa653' : '#759a4a'; bottom = '#5d7f38'; break;
    case 'peak': top = '#6b6f78'; bottom = '#484c55'; break;
    case 'ruin': top = checker ? '#8a7f68' : '#7f7460'; bottom = '#635a49'; break;
    default: top = checker ? '#79a84f' : '#6f9c46'; bottom = checker ? '#5d8a3a' : '#557f34';
  }
  const grad = ctx.createLinearGradient(px, py, px, py + t);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(px, py, t, t);

  // Deterministic ground speckle so tiles feel painted, not flat.
  for (let i = 0; i < 7; i++) {
    const sx = px + 6 + hash(x, y, i) * (t - 12);
    const sy = py + 6 + hash(y, x, i + 9) * (t - 12);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,220,0.10)' : 'rgba(20,40,10,0.13)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, 3.5, 1.8, hash(x, i, y) * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const cx = px + t / 2, cy = py + t / 2;
  if (terrain.id === 'river' || terrain.id === 'bridge') {
    ctx.strokeStyle = 'rgba(190,230,255,0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 16 + i * 22 + Math.sin(state.time * 1.6 + x + i * 2) * 2;
      ctx.beginPath();
      ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + t / 2, wy - 6, px + t - 8, wy);
      ctx.stroke();
    }
  }
  if (terrain.id === 'bridge') {
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(px + 2, py + 14, t - 4, t - 28);
    ctx.fillStyle = '#a1763f';
    for (let i = 0; i < 5; i++) ctx.fillRect(px + 4 + i * 14, py + 16, 11, t - 32);
    ctx.fillStyle = '#6e4c26';
    ctx.fillRect(px + 2, py + 12, t - 4, 5);
    ctx.fillRect(px + 2, py + t - 17, t - 4, 5);
  }
  if (terrain.id === 'forest') {
    for (const [ox, oy, s] of [[-18, 8, 1], [14, 2, 1.2], [0, -14, 0.85]]) {
      const tx = cx + ox, ty = cy + oy;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(tx + 3, ty + 20 * s, 13 * s, 4.5 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a3d20';
      ctx.fillRect(tx - 2.5 * s, ty + 8 * s, 5 * s, 12 * s);
      for (let layer = 0; layer < 3; layer++) {
        const w = (30 - layer * 7) * s, topY = ty - 26 * s + layer * 13 * s;
        ctx.fillStyle = ['#2c5a2a', '#356b31', '#407a39'][layer];
        ctx.beginPath();
        ctx.moveTo(tx - w / 2, topY + 16 * s);
        ctx.lineTo(tx, topY);
        ctx.lineTo(tx + w / 2, topY + 16 * s);
        ctx.closePath(); ctx.fill();
      }
    }
  }
  if (terrain.id === 'hill') {
    ctx.fillStyle = 'rgba(90,64,28,0.35)';
    ctx.beginPath(); ctx.ellipse(cx, cy + 14, 30, 13, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(255,238,190,0.7)';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(cx, cy + 16, 24, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy + 18, 15, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    text(ctx, '+1 RNG', cx, py + t - 11, { size: 10.5, color: '#ffe9b0', align: 'center', weight: 800, font: 'Verdana, sans-serif' });
  }
  if (terrain.id === 'village') {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(cx + 4, cy + 22, 26, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8dcc0';
    ctx.fillRect(cx - 20, cy - 4, 40, 26);
    ctx.fillStyle = '#a84a32';
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy - 4); ctx.lineTo(cx, cy - 26); ctx.lineTo(cx + 26, cy - 4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6e4c26';
    ctx.fillRect(cx - 6, cy + 6, 12, 16);
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(cx - 16, cy + 2, 8, 8);
    ctx.fillRect(cx + 9, cy + 2, 8, 8);
  }
  if (terrain.id === 'peak') {
    ctx.fillStyle = '#565b66';
    ctx.beginPath();
    ctx.moveTo(px + 6, py + t - 8); ctx.lineTo(cx - 6, py + 10); ctx.lineTo(cx + 12, py + 30);
    ctx.lineTo(px + t - 6, py + t - 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#eef2f8';
    ctx.beginPath();
    ctx.moveTo(cx - 13, py + 24); ctx.lineTo(cx - 6, py + 10); ctx.lineTo(cx + 3, py + 22);
    ctx.lineTo(cx - 4, py + 27); ctx.closePath(); ctx.fill();
  }
  if (terrain.id === 'ruin') {
    ctx.fillStyle = '#9a8f78';
    ctx.fillRect(px + 10, py + 18, 12, 40);
    ctx.fillRect(px + t - 24, py + 28, 12, 30);
    ctx.fillStyle = '#b3a888';
    ctx.fillRect(px + 7, py + 13, 18, 8);
    ctx.fillRect(px + t - 27, py + 23, 18, 8);
    ctx.fillStyle = 'rgba(60,50,35,0.5)';
    ctx.fillRect(px + 28, py + t - 20, 18, 9);
  }
}

// ------------------------------------------------------------------ figures
// A hand-drawn little soldier: cloak, head, class headgear and weapon.
// `s` scales a ~64px-tall figure; dir flips facing (heroes right, foes left).
export function drawFigure(ctx, unit, cx, baseY, s, time = 0) {
  const dir = unit.side === 'hero' ? 1 : -1;
  const bob = Math.sin(time * 2.2 + unit.bob) * 1.6 * s;
  const lungeX = unit.lunge > 0 ? Math.sin(unit.lunge * Math.PI) * 14 * s * (unit.lungeDir[0] || dir) : 0;
  const lungeY = unit.lunge > 0 ? Math.sin(unit.lunge * Math.PI) * 8 * s * unit.lungeDir[1] : 0;
  ctx.save();
  ctx.translate(cx + lungeX, baseY + bob + lungeY);
  ctx.scale(dir * s, s);
  if (unit.acted && unit.alive) ctx.globalAlpha = 0.72;

  // Cloak / body
  const body = ctx.createLinearGradient(0, -46, 0, 0);
  body.addColorStop(0, unit.color);
  body.addColorStop(1, '#1c140e');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-15, 0);
  ctx.quadraticCurveTo(-17, -30, -9, -42);
  ctx.lineTo(9, -42);
  ctx.quadraticCurveTo(17, -30, 15, 0);
  ctx.quadraticCurveTo(0, 4, -15, 0);
  ctx.fill();
  // Chest plate / tabard stripe
  ctx.fillStyle = unit.trim;
  ctx.globalAlpha *= 0.9;
  ctx.beginPath();
  ctx.moveTo(-5, -42); ctx.lineTo(5, -42); ctx.lineTo(7, -8); ctx.lineTo(-7, -8);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = unit.acted && unit.alive ? 0.72 : 1;
  // Belt
  ctx.fillStyle = '#3a2817';
  ctx.fillRect(-12, -16, 24, 5);
  ctx.fillStyle = GOLD;
  ctx.fillRect(-3, -15.5, 6, 4);

  // Head
  ctx.fillStyle = unit.skin;
  ctx.beginPath(); ctx.arc(0, -52, 10.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#241a12';
  ctx.beginPath(); ctx.arc(3.5, -52, 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-3.5, -52, 1.3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(90,50,30,0.8)';
  ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.arc(1, -47.5, 3.4, 0.25, Math.PI - 0.7); ctx.stroke();

  const cls = unit.cls;
  // Headgear per class
  if (cls === 'knight' || cls === 'warden') {
    ctx.fillStyle = cls === 'knight' ? '#b9c6d4' : '#2e333d';
    ctx.beginPath(); ctx.arc(0, -55, 11.5, Math.PI, 0); ctx.fill();
    ctx.fillRect(-11.5, -56, 23, 4);
    if (cls === 'knight') {
      ctx.fillStyle = '#c8452c';
      ctx.beginPath();
      ctx.moveTo(-2, -66); ctx.quadraticCurveTo(8, -72, 13, -62);
      ctx.quadraticCurveTo(6, -62, 2, -60); ctx.closePath(); ctx.fill();
    } else {
      ctx.strokeStyle = '#ff9a4d'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-10, -60); ctx.quadraticCurveTo(-19, -68, -17, -76); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(10, -60); ctx.quadraticCurveTo(19, -68, 17, -76); ctx.stroke();
    }
  } else if (cls === 'archer' || cls === 'skirmisher') {
    ctx.fillStyle = unit.hair;
    ctx.beginPath(); ctx.arc(0, -56, 11, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-10, -56); ctx.quadraticCurveTo(-15, -38, -11, -30);
    ctx.lineTo(-6, -34); ctx.quadraticCurveTo(-8, -46, -6, -55); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = unit.trim; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -56, 10.6, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
  } else if (cls === 'mage' || cls === 'hexer') {
    ctx.fillStyle = unit.color;
    ctx.beginPath();
    ctx.moveTo(-13, -56); ctx.lineTo(2, -80); ctx.quadraticCurveTo(12, -70, 13, -56);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2b1c10';
    ctx.beginPath(); ctx.ellipse(0, -56, 14.5, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = unit.hair;
    ctx.fillRect(-11, -54, 4.5, 15);
    ctx.fillRect(7, -54, 4.5, 15);
  } else if (cls === 'cleric') {
    ctx.fillStyle = '#f3e9d2';
    ctx.beginPath(); ctx.arc(0, -57, 11, Math.PI, 0); ctx.fill();
    ctx.fillRect(-11, -58, 22, 4.5);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(0, -62, 7, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
  } else if (cls === 'brute') {
    ctx.fillStyle = unit.hair;
    ctx.beginPath(); ctx.arc(0, -58, 11, Math.PI, 0); ctx.fill();
    ctx.fillRect(-9, -47, 18, 7); // heavy beard
  } else { // raider: war paint + topknot
    ctx.fillStyle = unit.hair;
    ctx.beginPath(); ctx.arc(0, -58, 10.5, Math.PI, 0); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -68, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c8452c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-8, -50); ctx.lineTo(8, -54); ctx.stroke();
  }

  // Weapons, held on the facing side
  ctx.lineCap = 'round';
  if (cls === 'knight') {
    ctx.strokeStyle = '#dfe8f2'; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.moveTo(14, -30); ctx.lineTo(26, -52); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(11, -33); ctx.lineTo(18, -27); ctx.stroke();
    ctx.fillStyle = '#31597f';
    ctx.beginPath();
    ctx.moveTo(-19, -40); ctx.lineTo(-9, -40); ctx.lineTo(-10, -18);
    ctx.quadraticCurveTo(-14, -12, -18, -18); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#cfe6ff'; ctx.lineWidth = 1.6; ctx.stroke();
  } else if (cls === 'archer' || cls === 'skirmisher') {
    ctx.strokeStyle = '#6e4c26'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(15, -34, 17, -Math.PI * 0.62, Math.PI * 0.62); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,240,230,0.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(15 + 17 * Math.cos(-Math.PI * 0.62), -34 + 17 * Math.sin(-Math.PI * 0.62));
    ctx.lineTo(15 + 17 * Math.cos(Math.PI * 0.62), -34 + 17 * Math.sin(Math.PI * 0.62));
    ctx.stroke();
    ctx.strokeStyle = '#d9c8a8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(4, -34); ctx.lineTo(27, -34); ctx.stroke();
    ctx.fillStyle = '#dfe8f2';
    ctx.beginPath(); ctx.moveTo(27, -37); ctx.lineTo(32, -34); ctx.lineTo(27, -31); ctx.closePath(); ctx.fill();
  } else if (cls === 'mage' || cls === 'hexer' || cls === 'cleric') {
    ctx.strokeStyle = '#5a3d20'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(15, -4); ctx.lineTo(19, -62); ctx.stroke();
    if (cls === 'cleric') {
      ctx.strokeStyle = GOLD; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(19, -74); ctx.lineTo(19, -58); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(12, -68); ctx.lineTo(26, -68); ctx.stroke();
    } else {
      const orb = cls === 'mage' ? '#ff9a4d' : '#b48aff';
      const glow = ctx.createRadialGradient(19, -66, 1, 19, -66, 13);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.35, orb);
      glow.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(19, -66, 13, 0, Math.PI * 2); ctx.fill();
    }
  } else if (cls === 'brute') {
    ctx.strokeStyle = '#5a3d20'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(14, -26); ctx.lineTo(27, -50); ctx.stroke();
    ctx.fillStyle = '#7a5a34';
    ctx.beginPath(); ctx.ellipse(29, -54, 7, 10, 0.5, 0, Math.PI * 2); ctx.fill();
  } else if (cls === 'warden') {
    ctx.strokeStyle = '#3a3f4a'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(15, -8); ctx.lineTo(22, -58); ctx.stroke();
    ctx.fillStyle = '#ff9a4d';
    ctx.beginPath();
    ctx.moveTo(22, -62); ctx.quadraticCurveTo(38, -54, 34, -38);
    ctx.quadraticCurveTo(27, -46, 21, -46); ctx.closePath(); ctx.fill();
  } else { // raider twin daggers
    ctx.strokeStyle = '#dfe8f2'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(13, -28); ctx.lineTo(24, -40); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-13, -28); ctx.lineTo(-22, -38); ctx.stroke();
  }

  if (unit.flash > 0) {
    ctx.globalAlpha = Math.min(0.75, unit.flash);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, -34, 19, 36, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawUnitOnBoard(ctx, state, unit) {
  const { x: cx, y: cy } = tileCenter(unit.px, unit.py);
  const baseY = cy + 26;
  const isActive = activeUnit(state)?.id === unit.id && state.screen === 'battle';
  // Ground shadow + team ring
  ctx.fillStyle = 'rgba(10,20,5,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, baseY + 3, 24, 7.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = unit.side === 'hero' ? '#57b6ff' : '#ff6a4d';
  ctx.lineWidth = isActive ? 3.6 : 2.2;
  ctx.beginPath(); ctx.ellipse(cx, baseY + 3, isActive ? 27 + Math.sin(state.time * 5) * 2 : 24, 8.5, 0, 0, Math.PI * 2); ctx.stroke();
  if (isActive) {
    ctx.fillStyle = GOLD;
    const ay = cy - 62 + Math.sin(state.time * 5) * 3;
    ctx.beginPath();
    ctx.moveTo(cx - 8, ay); ctx.lineTo(cx + 8, ay); ctx.lineTo(cx, ay + 10);
    ctx.closePath(); ctx.fill();
  }
  drawFigure(ctx, unit, cx, baseY, 0.92, state.time);
  // HP bar + number
  const w = 46, hx = cx - w / 2, hy = baseY + 9;
  ctx.fillStyle = 'rgba(15,10,6,0.78)';
  rr(ctx, hx - 1.5, hy - 1.5, w + 3, 10, 4); ctx.fill();
  const frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#6fce4e' : frac > 0.25 ? '#e8b34d' : '#e0523a';
  if (frac > 0) { rr(ctx, hx, hy, w * frac, 7, 3); ctx.fill(); }
  text(ctx, `${unit.hp}`, cx, hy + 3.5, { size: 10, color: '#ffffff', align: 'center', weight: 800, font: 'Verdana, sans-serif' });
  if (unit.acted && unit.alive) {
    text(ctx, 'done', cx, cy - 46, { size: 10, color: 'rgba(255,255,255,0.75)', align: 'center', weight: 700, font: 'Verdana, sans-serif' });
  }
}

function drawPortrait(ctx, state, unit, x, y, size, opts = {}) {
  const grad = ctx.createLinearGradient(x, y, x, y + size);
  grad.addColorStop(0, unit.side === 'hero' ? '#2c4a63' : '#5c2e22');
  grad.addColorStop(1, '#1c140e');
  rr(ctx, x, y, size, size, 8);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.save();
  rr(ctx, x, y, size, size, 8);
  ctx.clip();
  if (!unit.alive) ctx.globalAlpha = 0.35;
  else if (unit.acted) ctx.globalAlpha = 0.55;
  drawFigure(ctx, { ...unit, acted: false, flash: 0, lunge: 0 }, x + size / 2, y + size * 1.02, size / 78, state.time);
  ctx.restore();
  ctx.strokeStyle = opts.active ? GOLD : unit.side === 'hero' ? 'rgba(87,182,255,0.7)' : 'rgba(255,106,77,0.7)';
  ctx.lineWidth = opts.active ? 3 : 1.6;
  rr(ctx, x, y, size, size, 8);
  ctx.stroke();
  // mini HP
  const frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(x + 3, y + size - 7, size - 6, 4);
  ctx.fillStyle = frac > 0.5 ? '#6fce4e' : frac > 0.25 ? '#e8b34d' : '#e0523a';
  ctx.fillRect(x + 3, y + size - 7, (size - 6) * frac, 4);
  if (!unit.alive) {
    ctx.strokeStyle = '#ff5040'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + 6, y + 6); ctx.lineTo(x + size - 6, y + size - 6);
    ctx.moveTo(x + size - 6, y + 6); ctx.lineTo(x + 6, y + size - 6);
    ctx.stroke();
  }
}

// ------------------------------------------------------------------- chrome
function drawBackground(ctx, state) {
  const grad = ctx.createRadialGradient(430, 380, 120, 640, 400, 950);
  grad.addColorStop(0, '#3a2a1c');
  grad.addColorStop(0.55, '#241a12');
  grad.addColorStop(1, '#120d09');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  // Drifting embers
  for (let i = 0; i < 42; i++) {
    const speed = 9 + hash(i, 3, 7) * 16;
    const ex = (hash(i, 1, 2) * VIEW.w + Math.sin(state.time * 0.7 + i) * 14 + VIEW.w) % VIEW.w;
    const ey = VIEW.h - ((hash(i, 5, 6) * VIEW.h + state.time * speed) % VIEW.h);
    ctx.fillStyle = `rgba(255,${140 + Math.floor(hash(i, 8, 8) * 70)},60,${0.16 + hash(i, 4, 4) * 0.3})`;
    ctx.beginPath();
    ctx.arc(ex, ey, 1.1 + hash(i, 9, 1) * 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTopBar(ctx, state) {
  panelBox(ctx, 16, 12, VIEW.w - 32, 72, 'rgba(34,24,16,0.95)');
  text(ctx, 'EMBERFALL', 36, 34, { size: 25, color: GOLD, weight: 800 });
  text(ctx, 'T A C T I C S', 37, 60, { size: 13, color: DIM, weight: 700, font: 'Verdana, sans-serif' });
  text(ctx, state.map.name, 196, 34, { size: 16.5, color: INK, weight: 700 });
  text(ctx, `Round ${state.round}   ·   Heroes ${livingHeroes(state).length}/4   ·   Foes ${livingFoes(state).length}`, 196, 60,
    { size: 13.5, color: DIM, font: 'Verdana, sans-serif' });

  // Initiative queue: fastest first, active portrait ringed in gold.
  const order = state.order.map((id) => state.units.find((u) => u.id === id)).filter(Boolean);
  const size = order.length > 10 ? 43 : 52, gap = order.length > 10 ? 5 : 7;
  const totalW = order.length * (size + gap) - gap;
  let x = 800 - totalW / 2;
  text(ctx, 'TURN ORDER', 800, 22, { size: 10.5, color: DIM, align: 'center', weight: 800, font: 'Verdana, sans-serif' });
  order.forEach((unit, i) => {
    const isActive = i === state.turnIdx && state.screen === 'battle';
    drawPortrait(ctx, state, unit, x, isActive ? 26 : 30, size, { active: isActive });
    if (i < order.length - 1) {
      text(ctx, '›', x + size + gap / 2, 56, { size: 15, color: DIM, align: 'center' });
    }
    x += size + gap;
  });

  const muteBtn = addButton(state, 'mute', 1136, 24, 52, 48, isMuted() ? '♪✕' : '♪');
  drawButton(ctx, state, muteBtn);
  const helpBtn = addButton(state, 'help', 1196, 24, 52, 48, '?');
  drawButton(ctx, state, helpBtn);
}

function drawBoard(ctx, state) {
  // Frame
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = '#171008';
  rr(ctx, BOARD.x - 8, BOARD.y - 8, BOARD.cols * BOARD.tile + 16, BOARD.rows * BOARD.tile + 16, 14);
  ctx.fill();
  ctx.restore();

  for (let y = 0; y < BOARD.rows; y++) for (let x = 0; x < BOARD.cols; x++) drawTile(ctx, state, x, y);

  const active = activeUnit(state);
  const playerTurn = state.screen === 'battle' && active && active.side === 'hero' && !state.busy;
  if (playerTurn && (state.mode === 'move' || state.mode === 'menu')) {
    if (!state.moved) {
      for (const tile of reachableTiles(state, active).values()) {
        if (tile.x === active.x && tile.y === active.y) continue;
        ctx.fillStyle = 'rgba(70,150,255,0.20)';
        ctx.fillRect(BOARD.x + tile.x * BOARD.tile + 2, BOARD.y + tile.y * BOARD.tile + 2, BOARD.tile - 4, BOARD.tile - 4);
        ctx.strokeStyle = 'rgba(140,200,255,0.8)';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(BOARD.x + tile.x * BOARD.tile + 2, BOARD.y + tile.y * BOARD.tile + 2, BOARD.tile - 4, BOARD.tile - 4);
        ctx.fillStyle = 'rgba(190,225,255,0.85)';
        ctx.beginPath();
        ctx.arc(BOARD.x + tile.x * BOARD.tile + BOARD.tile / 2, BOARD.y + tile.y * BOARD.tile + BOARD.tile - 13, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const foe of attackTargets(state, active)) {
      ctx.fillStyle = 'rgba(255,70,45,0.30)';
      ctx.fillRect(BOARD.x + foe.x * BOARD.tile + 2, BOARD.y + foe.y * BOARD.tile + 2, BOARD.tile - 4, BOARD.tile - 4);
      ctx.strokeStyle = 'rgba(255,120,90,0.95)';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(BOARD.x + foe.x * BOARD.tile + 2, BOARD.y + foe.y * BOARD.tile + 2, BOARD.tile - 4, BOARD.tile - 4);
    }
  }
  if (playerTurn && state.mode === 'target-attack') {
    const [min, max] = effectiveRange(state, active);
    for (let y = 0; y < BOARD.rows; y++) for (let x = 0; x < BOARD.cols; x++) {
      const d = Math.abs(x - active.x) + Math.abs(y - active.y);
      if (d < min || d > max) continue;
      const foe = unitAt(state, x, y);
      ctx.fillStyle = foe && foe.side === 'foe' ? 'rgba(255,70,45,0.42)' : 'rgba(255,90,60,0.20)';
      ctx.fillRect(BOARD.x + x * BOARD.tile + 2, BOARD.y + y * BOARD.tile + 2, BOARD.tile - 4, BOARD.tile - 4);
    }
  }
  if (playerTurn && state.mode === 'target-heal') {
    for (const ally of healTargets(state, active)) {
      ctx.fillStyle = 'rgba(90,230,130,0.36)';
      ctx.fillRect(BOARD.x + ally.x * BOARD.tile + 2, BOARD.y + ally.y * BOARD.tile + 2, BOARD.tile - 4, BOARD.tile - 4);
      ctx.strokeStyle = 'rgba(150,255,180,0.95)';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(BOARD.x + ally.x * BOARD.tile + 2, BOARD.y + ally.y * BOARD.tile + 2, BOARD.tile - 4, BOARD.tile - 4);
    }
  }

  // Grid lines
  ctx.strokeStyle = 'rgba(30,22,12,0.4)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= BOARD.cols; x++) {
    ctx.beginPath();
    ctx.moveTo(BOARD.x + x * BOARD.tile, BOARD.y);
    ctx.lineTo(BOARD.x + x * BOARD.tile, BOARD.y + BOARD.rows * BOARD.tile);
    ctx.stroke();
  }
  for (let y = 0; y <= BOARD.rows; y++) {
    ctx.beginPath();
    ctx.moveTo(BOARD.x, BOARD.y + y * BOARD.tile);
    ctx.lineTo(BOARD.x + BOARD.cols * BOARD.tile, BOARD.y + y * BOARD.tile);
    ctx.stroke();
  }

  // Hover + keyboard cursor
  if (state.hover && state.screen === 'battle') {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(BOARD.x + state.hover.x * BOARD.tile + 1.5, BOARD.y + state.hover.y * BOARD.tile + 1.5, BOARD.tile - 3, BOARD.tile - 3);
  }
  if (state.screen === 'battle') {
    const c = state.cursor;
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2.6;
    const cx0 = BOARD.x + c.x * BOARD.tile, cy0 = BOARD.y + c.y * BOARD.tile, L = 15;
    ctx.beginPath();
    for (const [ox, oy, dx, dy] of [[0, 0, 1, 1], [BOARD.tile, 0, -1, 1], [0, BOARD.tile, 1, -1], [BOARD.tile, BOARD.tile, -1, -1]]) {
      ctx.moveTo(cx0 + ox + dx * L, cy0 + oy);
      ctx.lineTo(cx0 + ox, cy0 + oy);
      ctx.lineTo(cx0 + ox, cy0 + oy + dy * L);
    }
    ctx.stroke();
  }

  const sorted = state.units.filter((u) => u.alive).sort((a, b) => a.py - b.py);
  for (const unit of sorted) drawUnitOnBoard(ctx, state, unit);

  // Projectiles (arrows and fireballs arc between tiles)
  for (const p of state.projectiles) {
    const t = Math.min(1, p.t / p.dur);
    const from = tileCenter(p.x, p.y), to = tileCenter(p.tx, p.ty);
    const px = from.x + (to.x - from.x) * t;
    const py = from.y - 34 + (to.y - from.y) * t - Math.sin(t * Math.PI) * 46;
    if (p.kind === 'arrow') {
      const ang = Math.atan2(to.y - 34 - Math.cos(t * Math.PI) * 46 - (from.y - 34), to.x - from.x);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.strokeStyle = '#e8d9b0'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(11, 0); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(11, -3.4); ctx.lineTo(17, 0); ctx.lineTo(11, 3.4); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else {
      const glow = ctx.createRadialGradient(px, py, 1, px, py, 20);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.35, p.kind === 'heal' ? '#8affa8' : '#ff9a4d');
      glow.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(px, py, 20, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Floating combat numbers
  for (const f of state.floats) {
    const age = state.time - f.born;
    const { x, y } = tileCenter(f.x, f.y);
    ctx.globalAlpha = Math.max(0, 1 - age / f.life);
    ctx.font = `800 ${f.big ? 27 : 21}px Verdana, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(20,10,4,0.85)';
    const fy = y - 58 - Math.min(age, 0.85) * 42; // rise, then hover — screenshot-safe
    ctx.strokeText(f.text, x, fy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, x, fy);
  }
  ctx.globalAlpha = 1;

  rr(ctx, BOARD.x - 8, BOARD.y - 8, BOARD.cols * BOARD.tile + 16, BOARD.rows * BOARD.tile + 16, 14);
  ctx.strokeStyle = 'rgba(232,179,77,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function statChip(ctx, x, y, label, value) {
  rr(ctx, x, y, 76, 34, 7);
  ctx.fillStyle = 'rgba(255,240,210,0.07)';
  ctx.fill();
  text(ctx, label, x + 38, y + 10, { size: 9.5, color: DIM, align: 'center', weight: 800, font: 'Verdana, sans-serif' });
  text(ctx, value, x + 38, y + 24, { size: 15, color: INK, align: 'center', weight: 800, font: 'Verdana, sans-serif' });
}

function drawPanel(ctx, state) {
  const { x, y, w, h } = PANEL;
  panelBox(ctx, x, y, w, h);
  const inner = x + 18, innerW = w - 36;

  text(ctx, 'OBJECTIVE', inner, y + 22, { size: 11, color: GOLD, weight: 800, font: 'Verdana, sans-serif' });
  text(ctx, state.map.objective, inner, y + 44, { size: 15.5, color: INK });
  ctx.strokeStyle = 'rgba(232,179,77,0.3)';
  ctx.beginPath(); ctx.moveTo(inner, y + 62); ctx.lineTo(inner + innerW, y + 62); ctx.stroke();

  const active = activeUnit(state);
  const hovered = state.hover ? unitAt(state, state.hover.x, state.hover.y) : null;
  // During a hero's turn the card stays on that hero (the forecast card
  // covers the hovered foe); otherwise it follows the mouse.
  const focus = (active && active.side === 'hero' && state.screen === 'battle') ? active : (hovered || active);
  if (focus) {
    const c = CLASSES[focus.cls];
    drawPortrait(ctx, state, focus, inner, y + 76, 92, { active: focus.id === active?.id });
    const tx = inner + 108;
    text(ctx, focus.name, tx, y + 92, { size: 24, color: INK, weight: 800 });
    text(ctx, `${c.title} · ${focus.side === 'hero' ? 'Hero' : 'Ember host'}`, tx, y + 116, { size: 14, color: focus.side === 'hero' ? '#8fd0ff' : '#ffab90' });
    // HP bar
    const barW = innerW - 108;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    rr(ctx, tx, y + 130, barW, 17, 6); ctx.fill();
    const frac = Math.max(0, focus.hp / focus.maxHp);
    ctx.fillStyle = frac > 0.5 ? '#6fce4e' : frac > 0.25 ? '#e8b34d' : '#e0523a';
    if (frac > 0) { rr(ctx, tx, y + 130, barW * frac, 17, 6); ctx.fill(); }
    text(ctx, `HP ${focus.hp} / ${focus.maxHp}`, tx + barW / 2, y + 139, { size: 12.5, color: '#fff', align: 'center', weight: 800, font: 'Verdana, sans-serif' });
    const [rMin, rMax] = effectiveRange(state, focus);
    const rangeLabel = rMin === rMax ? `${rMax}` : `${rMin}-${rMax}`;
    const chips = [['ATK', c.atk], ['DEF', c.def], ['MOVE', c.move], ['RANGE', rangeLabel], ['SPEED', c.spd]];
    chips.forEach(([label, value], i) => statChip(ctx, inner + i * (76 + 7), y + 178, label, String(value)));
    text(ctx, c.blurb, inner, y + 232, { size: 13.5, color: DIM });
    const ground = terrainAt(state, focus.x, focus.y);
    text(ctx, `Standing on: ${ground.name}`, inner, y + 254, { size: 13.5, color: '#d8c9a3' });
  }

  // Action menu
  const menuY = y + 278;
  text(ctx, 'ACTION', inner, menuY, { size: 11, color: GOLD, weight: 800, font: 'Verdana, sans-serif' });
  const playerTurn = state.screen === 'battle' && active && active.side === 'hero' && !state.busy;
  const canAttack = playerTurn && attackTargets(state, active).length > 0;
  const canHeal = playerTurn && healTargets(state, active).length > 0;
  const bw = (innerW - 12) / 2, bh = 46;
  const buttons = [
    addButton(state, 'attack', inner, menuY + 14, bw, bh,
      state.mode === 'target-attack' ? 'Choose target…' : 'Attack  [A]', canAttack || state.mode === 'target-attack', state.mode === 'target-attack'),
    addButton(state, 'heal', inner + bw + 12, menuY + 14, bw, bh,
      state.mode === 'target-heal' ? 'Choose ally…' : 'Heal  [H]', canHeal || state.mode === 'target-heal', state.mode === 'target-heal'),
    addButton(state, 'wait', inner, menuY + 14 + bh + 10, bw, bh, 'Wait / End  [E]', playerTurn),
    playerTurn && state.moved
      ? addButton(state, 'undo', inner + bw + 12, menuY + 14 + bh + 10, bw, bh, 'Undo Move  [U]', true)
      : addButton(state, 'restart', inner + bw + 12, menuY + 14 + bh + 10, bw, bh, 'Restart  [R]', state.screen === 'battle'),
  ];
  for (const b of buttons) drawButton(ctx, state, b);
  const hint = !active ? '' : active.side === 'foe'
    ? `${active.name} is acting…`
    : state.mode === 'target-attack' ? 'Click a foe in the red zone. Esc cancels.'
    : state.mode === 'target-heal' ? 'Click a wounded ally in green. Esc cancels.'
    : state.moved ? 'Moved. Now attack, heal, or wait.'
    : `Blue tiles: ${active.name} can move there. Red: foes in range.`;
  text(ctx, hint, inner, menuY + 14 + bh * 2 + 28, { size: 13.5, color: '#d8c9a3' });

  // Forecast or terrain card
  const cardY = y + 448;
  rr(ctx, inner, cardY, innerW, 64, 9);
  ctx.fillStyle = 'rgba(255,240,210,0.06)';
  ctx.fill();
  const hoverUnit = state.hover ? unitAt(state, state.hover.x, state.hover.y) : null;
  if (playerTurn && hoverUnit && hoverUnit.side === 'foe' && inRange(state, active, hoverUnit.x, hoverUnit.y)) {
    const dmg = damagePreview(state, active, hoverUnit);
    const hit = hitChance(state, active, hoverUnit);
    const counter = inRange(state, hoverUnit, active.x, active.y)
      ? `Counter: ${damagePreview(state, hoverUnit, active, COMBAT.counterScale)} dmg at ${hitChance(state, hoverUnit, active)}%`
      : 'No counterattack (out of their range)';
    text(ctx, `Forecast — ${active.name} → ${hoverUnit.name}`, inner + 14, cardY + 17, { size: 14.5, color: GOLD, weight: 800 });
    text(ctx, `${dmg} damage · ${hit}% to hit${CLASSES[active.cls].splash ? ' · splashes neighbours' : ''}`, inner + 14, cardY + 38, { size: 14, color: INK });
    text(ctx, counter, inner + 14, cardY + 56, { size: 13, color: DIM });
  } else {
    const tile = state.hover || state.cursor;
    const ground = terrainAt(state, tile.x, tile.y);
    text(ctx, `Terrain — ${ground.name}`, inner + 14, cardY + 17, { size: 14.5, color: GOLD, weight: 800 });
    wrapText(ctx, TERRAIN_HELP[ground.id], inner + 14, cardY + 38, innerW - 28, 17, { size: 13.5, color: INK });
  }

  // Battle log
  const logY = y + 526;
  text(ctx, 'BATTLE LOG', inner, logY, { size: 11, color: GOLD, weight: 800, font: 'Verdana, sans-serif' });
  const lines = state.log.slice(-4);
  lines.forEach((line, i) => {
    text(ctx, line, inner, logY + 20 + i * 18, { size: 13, color: i === lines.length - 1 ? INK : DIM });
  });
}

function wrapText(ctx, str, x, y, maxW, lineH, opts = {}) {
  const words = str.split(' ');
  let line = '', cy = y;
  ctx.font = `${opts.weight || 600} ${opts.size || 14}px Georgia, serif`;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxW && line) {
      text(ctx, line, x, cy, opts);
      line = word; cy += lineH;
    } else line = trial;
  }
  if (line) text(ctx, line, x, cy, opts);
  return cy;
}

function drawBanner(ctx, state) {
  if (!state.banner) return;
  const age = state.time - state.banner.born;
  if (age > state.banner.dur) return;
  const fade = Math.min(1, age / 0.18, (state.banner.dur - age) / 0.3);
  ctx.save();
  ctx.globalAlpha = Math.max(0, fade);
  const w = 560, h = 92, x = BOARD.x + (BOARD.cols * BOARD.tile - w) / 2, y = 330;
  panelBox(ctx, x, y, w, h, state.banner.enemy ? 'rgba(64,26,18,0.94)' : 'rgba(30,42,58,0.94)');
  text(ctx, state.banner.text, x + w / 2, y + 36, { size: 34, color: state.banner.enemy ? '#ffb08a' : '#bfe2ff', align: 'center', weight: 800 });
  if (state.banner.sub) text(ctx, state.banner.sub, x + w / 2, y + 66, { size: 15, color: INK, align: 'center' });
  ctx.restore();
}

function drawTitle(ctx, state) {
  ctx.fillStyle = 'rgba(10,7,4,0.62)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  const x = 90, y = 92, w = 640, h = 616;
  panelBox(ctx, x, y, w, h, 'rgba(32,22,14,0.96)');
  text(ctx, 'EMBERFALL', x + w / 2, y + 78, { size: 66, color: GOLD, align: 'center', weight: 800 });
  text(ctx, 'T A C T I C S', x + w / 2, y + 126, { size: 26, color: INK, align: 'center', weight: 700, font: 'Verdana, sans-serif' });
  text(ctx, 'Four heroes. Two battlefields. One ember host to break.', x + w / 2, y + 164, { size: 16.5, color: DIM, align: 'center' });

  const heroes = state.units.filter((u) => u.side === 'hero');
  heroes.forEach((hero, i) => {
    const hx = x + 92 + i * 132;
    drawFigure(ctx, { ...hero, acted: false, flash: 0, lunge: 0 }, hx, y + 292, 1.25, state.time + i);
    text(ctx, hero.name, hx, y + 316, { size: 16, color: INK, align: 'center', weight: 800 });
    text(ctx, CLASSES[hero.cls].title, hx, y + 338, { size: 12.5, color: DIM, align: 'center' });
  });

  const lines = [
    'Units act in initiative order (top bar). On a hero\'s turn,',
    'click a blue tile to move, then Attack, Heal or Wait.',
    'Forests give cover, hills extend range, villages heal,',
    'and the river can only be crossed at the bridge.',
    'Defeat every foe on both maps to win.',
  ];
  lines.forEach((line, i) => text(ctx, line, x + w / 2, y + 382 + i * 23, { size: 15.5, color: '#e6d9bc', align: 'center' }));

  const start = addButton(state, 'start', x + w / 2 - 150, y + 516, 300, 56, '▶  Start Battle', true, true);
  drawButton(ctx, state, start);
  text(ctx, 'Mouse or keyboard · Arrows/WASD + Enter · A attack · H heal · E wait · M mute', x + w / 2, y + 592,
    { size: 12.5, color: DIM, align: 'center', font: 'Verdana, sans-serif' });

  // Right-hand briefing card
  const bx = 776, bw = 414;
  panelBox(ctx, bx, y, bw, h, 'rgba(32,22,14,0.96)');
  text(ctx, 'THE CAMPAIGN', bx + 28, y + 44, { size: 15, color: GOLD, weight: 800, font: 'Verdana, sans-serif' });
  const brief = [
    ['Map 1 — Ember Ford', 'The host holds the far bank. Cross the bridge under fire, or wade the flanks through forest cover.'],
    ['Map 2 — The Ashen Keep', 'The Ash Warden waits in his yard with five guards. The party rests between maps: survivors heal fully, the fallen return at half strength.'],
    ['Terrain matters', 'Forest −30% to be hit · Hill +1 range · Ruins −25% · Village heals 5 · River blocks all but the bridge.'],
    ['Watch the counter', 'A surviving defender strikes back at 45% if you stand in their range. Archers cannot shoot adjacent foes.'],
  ];
  let cy = y + 84;
  for (const [head, body] of brief) {
    text(ctx, head, bx + 28, cy, { size: 17, color: INK, weight: 800 });
    cy = wrapText(ctx, body, bx + 28, cy + 26, bw - 56, 21, { size: 14.5, color: DIM }) + 44;
  }
}

function drawEndScreen(ctx, state) {
  ctx.fillStyle = 'rgba(10,7,4,0.66)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  const w = 620, h = 470, x = (VIEW.w - w) / 2, y = (VIEW.h - h) / 2;
  panelBox(ctx, x, y, w, h, 'rgba(32,22,14,0.97)');
  const won = state.screen !== 'defeat';
  const title = state.screen === 'victory' ? 'VICTORY!' : state.screen === 'mapclear' ? 'FORD TAKEN!' : 'DEFEAT';
  text(ctx, title, x + w / 2, y + 72, { size: 56, color: won ? GOLD : '#ff8a6a', align: 'center', weight: 800 });
  const sub = state.screen === 'victory'
    ? 'The ember host is broken and the valley breathes again.'
    : state.screen === 'mapclear'
      ? 'The ford is yours. The Ashen Keep still stands — press on?'
      : 'The heroes fall beneath the embers. Regroup and try again.';
  text(ctx, sub, x + w / 2, y + 118, { size: 16, color: DIM, align: 'center' });

  const heroes = state.units.filter((u) => u.side === 'hero');
  heroes.forEach((hero, i) => {
    const hx = x + 110 + i * 134;
    ctx.save();
    if (!hero.alive) ctx.globalAlpha = 0.35;
    drawFigure(ctx, { ...hero, acted: false, flash: 0, lunge: 0 }, hx, y + 248, 1.15, state.time + i);
    ctx.restore();
    text(ctx, hero.name, hx, y + 270, { size: 15, color: INK, align: 'center', weight: 800 });
    text(ctx, hero.alive ? `${hero.hp}/${hero.maxHp} HP` : 'fallen', hx, y + 290,
      { size: 12.5, color: hero.alive ? '#9fe08a' : '#ff8a6a', align: 'center' });
  });

  const stats = [
    ['Rounds fought', state.round],
    ['Foes defeated', state.stats.kills],
    ['Damage dealt', state.stats.damage],
    ['Healing done', state.stats.heals],
  ];
  stats.forEach(([label, value], i) => {
    const sx = x + 70 + i * 128;
    text(ctx, String(value), sx + 54, y + 338, { size: 26, color: GOLD, align: 'center', weight: 800, font: 'Verdana, sans-serif' });
    text(ctx, label, sx + 54, y + 364, { size: 11.5, color: DIM, align: 'center', font: 'Verdana, sans-serif' });
  });

  if (state.screen === 'mapclear') {
    const next = addButton(state, 'nextmap', x + w / 2 - 170, y + 392, 340, 54, '▶  Storm the Ashen Keep', true, true);
    drawButton(ctx, state, next);
  } else {
    const again = addButton(state, 'playagain', x + w / 2 - 150, y + 392, 300, 54, '↻  Play Again', true, true);
    drawButton(ctx, state, again);
  }
}

function drawHelp(ctx, state) {
  ctx.fillStyle = 'rgba(10,7,4,0.72)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  const w = 720, h = 560, x = (VIEW.w - w) / 2, y = (VIEW.h - h) / 2;
  panelBox(ctx, x, y, w, h, 'rgba(32,22,14,0.98)');
  text(ctx, 'HOW TO PLAY', x + w / 2, y + 48, { size: 32, color: GOLD, align: 'center', weight: 800 });
  const rows = [
    ['Goal', 'Defeat every foe on both maps. If all four heroes fall, you lose.'],
    ['Turn order', 'The top bar is the initiative queue — fastest unit first, each round. Gold ring = acting now.'],
    ['Move', 'Click a blue tile (or arrows/WASD + Enter). Forests, hills and ruins cost 2 movement.'],
    ['Attack', 'Click a red foe, or press A then click. Archers shoot range 2–3, never adjacent.'],
    ['Heal', 'Tomas mends a wounded ally within 2 tiles for 14 HP (H).'],
    ['Wait', 'End the hero\'s turn (E). Esc cancels targeting. R restarts the map, M mutes.'],
    ['Terrain', 'Forest −30% to be hit, +2 defence. Hill +1 range. Village heals 5/turn. River: bridge only.'],
    ['Counters', 'Surviving defenders counter at 45% damage if you are in their range. Mind the forecast card.'],
  ];
  let cy = y + 96;
  for (const [head, body] of rows) {
    text(ctx, head, x + 36, cy, { size: 15.5, color: GOLD, weight: 800 });
    cy = wrapText(ctx, body, x + 168, cy, w - 204, 20, { size: 14.5, color: INK }) + 30;
  }
  const close = addButton(state, 'closehelp', x + w / 2 - 110, y + h - 72, 220, 48, 'Back to Battle', true, true);
  drawButton(ctx, state, close);
}

export function draw(ctx, state) {
  state.buttons = [];
  drawBackground(ctx, state);
  drawTopBar(ctx, state);
  drawBoard(ctx, state);
  drawPanel(ctx, state);
  // Bottom hint strip
  text(ctx, 'Click blue tile = move · Click red foe = attack · A/H/E actions · Arrows + Enter · ? help · M mute',
    BOARD.x + 4, 734, { size: 13.5, color: DIM, font: 'Verdana, sans-serif' });
  text(ctx, state.screen === 'battle'
    ? `${livingFoes(state).length} foes remain on ${state.map.name.split('—')[1]?.trim() || ''}`
    : 'Emberfall Tactics',
    PANEL.x + PANEL.w, 734, { size: 13.5, color: DIM, align: 'right', font: 'Verdana, sans-serif' });
  drawBanner(ctx, state);
  if (state.screen === 'title') drawTitle(ctx, state);
  if (state.screen === 'mapclear' || state.screen === 'victory' || state.screen === 'defeat') drawEndScreen(ctx, state);
  if (state.showHelp) drawHelp(ctx, state);
}
