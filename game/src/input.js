// Emberfall Tactics — mouse and keyboard translation. Raw events become
// three intents for main.js: a button press, a board-tile click, or a key.
// Hover state is written straight into the game state for the renderer.

import { pxToTile } from './render.js';

export function attachInput(canvas, state, actions) {
  function toView(event) {
    const rect = canvas.getBoundingClientRect();
    const t = state.viewTransform || { scale: 1, ox: 0, oy: 0 };
    return {
      x: (event.clientX - rect.left - t.ox) / t.scale,
      y: (event.clientY - rect.top - t.oy) / t.scale,
    };
  }

  function buttonAt(px, py) {
    // Later buttons are drawn on top, so search in reverse.
    for (let i = state.buttons.length - 1; i >= 0; i--) {
      const b = state.buttons[i];
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return b;
    }
    return null;
  }

  canvas.addEventListener('pointermove', (event) => {
    const p = toView(event);
    state.hover = pxToTile(p.x, p.y);
    const btn = buttonAt(p.x, p.y);
    state.hoverButton = btn && btn.enabled ? btn.id : null;
    canvas.style.cursor = btn && btn.enabled ? 'pointer' : state.hover ? 'pointer' : 'default';
  });

  canvas.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    const p = toView(event);
    const btn = buttonAt(p.x, p.y);
    if (btn) {
      if (btn.enabled) actions.onButton(btn.id);
      return;
    }
    const tile = pxToTile(p.x, p.y);
    if (tile) actions.onTile(tile.x, tile.y);
  });

  canvas.addEventListener('pointerleave', () => {
    state.hover = null;
    state.hoverButton = null;
  });

  window.addEventListener('keydown', (event) => {
    const key = event.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Tab'].includes(key)) event.preventDefault();
    actions.onKey(key);
  });
}
