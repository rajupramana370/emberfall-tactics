// Emberfall Tactics — tiny synthesized sound effects. No audio files: every
// cue is a short WebAudio oscillator envelope, created on first interaction
// so the browser's autoplay rules are respected. M toggles mute.

let ctx = null;
let muted = false;

function ensureContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function isMuted() { return muted; }
export function toggleMute() { muted = !muted; return muted; }

// One pitched blip: frequency glides from `from` to `to` over `dur` seconds.
function tone(from, to, dur, { type = 'sine', gain = 0.12, delay = 0 } = {}) {
  if (muted) return;
  const ac = ensureContext();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + dur);
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// Filtered noise burst for impacts and fire.
function noise(dur, { gain = 0.1, delay = 0, freq = 900 } = {}) {
  if (muted) return;
  const ac = ensureContext();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = freq;
  const amp = ac.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  select()  { tone(660, 880, 0.07, { type: 'triangle', gain: 0.06 }); },
  step()    { noise(0.05, { gain: 0.03, freq: 500 }); },
  sword()   { noise(0.14, { gain: 0.12, freq: 2600 }); tone(320, 90, 0.14, { type: 'sawtooth', gain: 0.05 }); },
  bow()     { tone(900, 300, 0.16, { type: 'triangle', gain: 0.07 }); noise(0.08, { gain: 0.04, freq: 1800, delay: 0.05 }); },
  fire()    { noise(0.4, { gain: 0.14, freq: 700 }); tone(180, 60, 0.4, { type: 'sawtooth', gain: 0.05 }); },
  hurt()    { tone(220, 110, 0.16, { type: 'square', gain: 0.06 }); },
  miss()    { tone(500, 900, 0.12, { type: 'sine', gain: 0.05 }); },
  heal()    { [523, 659, 784].forEach((f, i) => tone(f, f, 0.22, { type: 'sine', gain: 0.07, delay: i * 0.09 })); },
  death()   { tone(300, 55, 0.55, { type: 'triangle', gain: 0.11 }); noise(0.3, { gain: 0.06, freq: 400 }); },
  turn()    { tone(440, 440, 0.1, { type: 'triangle', gain: 0.06 }); tone(587, 587, 0.14, { type: 'triangle', gain: 0.06, delay: 0.1 }); },
  enemy()   { tone(196, 147, 0.25, { type: 'sawtooth', gain: 0.05 }); },
  victory() { [392, 523, 659, 784].forEach((f, i) => tone(f, f, 0.34, { type: 'triangle', gain: 0.1, delay: i * 0.14 })); },
  defeat()  { [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.97, 0.4, { type: 'triangle', gain: 0.09, delay: i * 0.18 })); },
  ui()      { tone(520, 640, 0.06, { type: 'triangle', gain: 0.05 }); },
};
