// Generates the Frutiger Aero interface sound pack into app/public/sounds.
// Pure Node math synthesis — no outside tools or assets needed.
// Run: node scripts/build-aero-sounds.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 44100;
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'public', 'sounds');
fs.mkdirSync(outDir, { recursive: true });

function buffer(seconds) {
  return new Float32Array(Math.ceil(seconds * SR));
}

// A single gliding tone with exponential decay and choice of harmonics.
function addTone(buf, { start = 0, dur = 0.3, f0 = 440, f1 = null, gain = 0.3, attack = 0.004, decay = 10, harmonics = [[1, 1]] }) {
  const fEnd = f1 == null ? f0 : f1;
  const s0 = Math.round(start * SR);
  const n = Math.round(dur * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const idx = s0 + i;
    if (idx < 0 || idx >= buf.length) continue;
    const t = i / SR;
    const u = n > 1 ? i / (n - 1) : 0;
    const f = f0 * Math.pow(fEnd / f0, u);
    ph += (2 * Math.PI * f) / SR;
    let env = Math.min(1, t / attack) * Math.exp(-decay * t);
    env *= Math.min(1, (dur - t) / 0.012);
    let s = 0;
    for (const [mult, amp] of harmonics) s += amp * Math.sin(ph * mult);
    buf[idx] += s * env * gain;
  }
}

// Soft airy shimmer (filtered noise swell).
function addNoise(buf, { start = 0, dur = 0.4, gain = 0.05, attack = 0.05, decay = 4, smooth = 0.9 }) {
  const s0 = Math.round(start * SR);
  const n = Math.round(dur * SR);
  let lp = 0;
  let lp2 = 0;
  for (let i = 0; i < n; i++) {
    const idx = s0 + i;
    if (idx < 0 || idx >= buf.length) continue;
    const t = i / SR;
    const white = Math.random() * 2 - 1;
    lp = lp * smooth + white * (1 - smooth);
    lp2 = lp2 * 0.7 + lp * 0.3;
    let env = Math.min(1, t / attack) * Math.exp(-decay * t);
    env *= Math.min(1, (dur - t) / 0.05);
    buf[idx] += lp2 * env * gain;
  }
}

function applyEcho(buf, delay, feedback, mix) {
  const d = Math.round(delay * SR);
  const wet = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const prev = i - d;
    wet[i] = prev >= 0 ? buf[prev] + wet[prev] * feedback : 0;
  }
  for (let i = 0; i < buf.length; i++) buf[i] += wet[i] * mix;
}

function normalize(buf, peak = 0.72) {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  if (max > 0) {
    const k = peak / max;
    for (let i = 0; i < buf.length; i++) buf[i] *= k;
  }
  const fade = Math.min(Math.floor(0.003 * SR), Math.floor(buf.length / 2));
  for (let i = 0; i < fade; i++) {
    buf[i] *= i / fade;
    buf[buf.length - 1 - i] *= i / fade;
  }
}

function writeWav(name, buf) {
  const n = buf.length;
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + n * 2, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, buf[i]));
    out.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path.join(outDir, name), out);
  console.log('WROTE ' + name + ' (' + (n / SR).toFixed(2) + 's, ' + out.length + ' bytes)');
}

const GLASS = [[1, 1], [2, 0.3], [3, 0.12], [4, 0.05]];
const SOFT = [[1, 1], [2, 0.18], [3, 0.06]];
const BUBBLE = [[1, 1], [2, 0.22], [3, 0.05]];

function make(name, seconds, build, peak = 0.72) {
  const buf = buffer(seconds);
  build(buf);
  normalize(buf, peak);
  writeWav(name, buf);
}

// Glassy water-drop tick for buttons.
make('click.wav', 0.16, (b) => {
  addTone(b, { start: 0, dur: 0.085, f0: 950, f1: 1700, gain: 0.42, attack: 0.0015, decay: 26, harmonics: [[1, 1], [2, 0.25]] });
  addTone(b, { start: 0.008, dur: 0.09, f0: 2350, gain: 0.12, attack: 0.002, decay: 34 });
  addTone(b, { start: 0.002, dur: 0.05, f0: 420, gain: 0.1, attack: 0.002, decay: 30 });
});

// Soft bubble blip for switching tabs.
make('tab.wav', 0.18, (b) => {
  addTone(b, { dur: 0.1, f0: 720, f1: 1240, gain: 0.4, attack: 0.002, decay: 22, harmonics: BUBBLE });
  addTone(b, { start: 0.01, dur: 0.1, f0: 1900, gain: 0.1, decay: 30 });
});

// Two rising bubbles with a glass chime for a new tab.
make('newtab.wav', 0.5, (b) => {
  addTone(b, { start: 0, dur: 0.13, f0: 480, f1: 1150, gain: 0.34, attack: 0.004, decay: 11, harmonics: BUBBLE });
  addTone(b, { start: 0.085, dur: 0.14, f0: 640, f1: 1530, gain: 0.3, attack: 0.004, decay: 12, harmonics: BUBBLE });
  addTone(b, { start: 0.16, dur: 0.34, f0: 1318.5, gain: 0.2, attack: 0.003, decay: 9, harmonics: GLASS });
  addTone(b, { start: 0.185, dur: 0.32, f0: 1975.5, gain: 0.13, attack: 0.003, decay: 10, harmonics: GLASS });
  applyEcho(b, 0.09, 0.3, 0.22);
});

// Falling droplet for closing a tab.
make('closetab.wav', 0.3, (b) => {
  addTone(b, { start: 0, dur: 0.18, f0: 1080, f1: 430, gain: 0.4, attack: 0.003, decay: 12, harmonics: BUBBLE });
  addTone(b, { start: 0.02, dur: 0.2, f0: 560, f1: 300, gain: 0.18, attack: 0.004, decay: 14, harmonics: SOFT });
  addTone(b, { start: 0, dur: 0.03, f0: 2000, gain: 0.08, attack: 0.001, decay: 40 });
});

// Rising glass arpeggio for toasts and alerts.
make('toast.wav', 0.95, (b) => {
  const notes = [1318.5, 1568.0, 1975.5, 2637.0];
  notes.forEach((f, i) => {
    addTone(b, { start: 0.02 + i * 0.075, dur: 0.55, f0: f, gain: i === 3 ? 0.12 : 0.24, attack: 0.003, decay: 8.5, harmonics: GLASS });
  });
  addTone(b, { start: 0, dur: 0.06, f0: 700, f1: 1400, gain: 0.15, attack: 0.002, decay: 20, harmonics: BUBBLE });
  applyEcho(b, 0.12, 0.35, 0.28);
});

// Bright glass bubble and sparkle when you click your chosen assistant.
make('assistant-click.wav', 0.58, (b) => {
  addTone(b, { start: 0, dur: 0.13, f0: 600, f1: 1420, gain: 0.36, attack: 0.002, decay: 14, harmonics: BUBBLE });
  addTone(b, { start: 0.035, dur: 0.42, f0: 1046.5, gain: 0.25, attack: 0.003, decay: 9.5, harmonics: GLASS });
  addTone(b, { start: 0.095, dur: 0.4, f0: 1568.0, gain: 0.2, attack: 0.003, decay: 10.5, harmonics: GLASS });
  addTone(b, { start: 0.15, dur: 0.36, f0: 2093.0, gain: 0.14, attack: 0.003, decay: 12, harmonics: GLASS });
  addTone(b, { start: 0.004, dur: 0.05, f0: 2600, gain: 0.09, attack: 0.001, decay: 38 });
  addNoise(b, { start: 0.01, dur: 0.24, gain: 0.035, attack: 0.03, decay: 11, smooth: 0.93 });
  applyEcho(b, 0.09, 0.28, 0.22);
}, 0.68);

// Soft bubble and bell when the assistant answers.
make('assistant.wav', 0.75, (b) => {
  addTone(b, { start: 0, dur: 0.1, f0: 520, f1: 1020, gain: 0.28, attack: 0.003, decay: 14, harmonics: BUBBLE });
  addTone(b, { start: 0.08, dur: 0.5, f0: 880.0, gain: 0.24, attack: 0.004, decay: 8, harmonics: GLASS });
  addTone(b, { start: 0.13, dur: 0.45, f0: 1318.5, gain: 0.15, attack: 0.004, decay: 9, harmonics: GLASS });
  applyEcho(b, 0.1, 0.3, 0.22);
});

// Pouring bubbles and a chime when a download finishes.
make('download.wav', 0.85, (b) => {
  const bubbles = [[0, 430, 920], [0.07, 560, 1180], [0.14, 700, 1480]];
  bubbles.forEach(([st, a, c]) => addTone(b, { start: st, dur: 0.11, f0: a, f1: c, gain: 0.28, attack: 0.003, decay: 15, harmonics: BUBBLE }));
  addTone(b, { start: 0.23, dur: 0.5, f0: 1046.5, gain: 0.22, attack: 0.004, decay: 8.5, harmonics: GLASS });
  addTone(b, { start: 0.28, dur: 0.46, f0: 1568.0, gain: 0.15, attack: 0.004, decay: 9, harmonics: GLASS });
  applyEcho(b, 0.1, 0.3, 0.22);
});

// Soft low double tone for errors.
make('error.wav', 0.5, (b) => {
  addTone(b, { start: 0, dur: 0.16, f0: 392, f1: 330, gain: 0.34, attack: 0.01, decay: 12, harmonics: SOFT });
  addTone(b, { start: 0.17, dur: 0.22, f0: 330, f1: 247, gain: 0.3, attack: 0.012, decay: 10.5, harmonics: SOFT });
});

// Warm glass swell for the logon welcome screen.
make('unlock.wav', 1.6, (b) => {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  notes.forEach((f, i) => addTone(b, { start: 0.03 + i * 0.085, dur: 0.85, f0: f, gain: i === 4 ? 0.15 : 0.2, attack: 0.005, decay: 4.2, harmonics: GLASS }));
  addTone(b, { start: 0.02, dur: 0.14, f0: 480, f1: 1120, gain: 0.22, attack: 0.004, decay: 12, harmonics: BUBBLE });
  addTone(b, { start: 0.3, dur: 0.06, f0: 900, f1: 1800, gain: 0.1, attack: 0.002, decay: 20, harmonics: BUBBLE });
  addNoise(b, { start: 0.02, dur: 0.9, gain: 0.06, attack: 0.08, decay: 2.2, smooth: 0.92 });
  applyEcho(b, 0.16, 0.34, 0.3);
}, 0.68);
