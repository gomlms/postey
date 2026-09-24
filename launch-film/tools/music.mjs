// The bed, synthesised in code, in the PennyBook film's manner but with more
// motion: a held minor pad under the opening question, then at the reveal a
// warm pad, felt-piano chords, a plucked arpeggio and a soft sub, moving
// through a four-chord loop in F that resolves on the end card and rings out.
// Written as 44.1 kHz 16-bit stereo WAV.
// Usage: node tools/music.mjs <seconds> <revealAt> <resolveAt> <out.wav>
import { writeFileSync } from "node:fs";

const [, , lenArg = "90", revealArg = "10.4", resolveArg = "83.0", out = "public/audio/bed.wav"] = process.argv;
const SR = 44100;
const LEN = Number(lenArg);
const REVEAL = Number(revealArg);
const RESOLVE = Number(resolveArg);
const N = Math.floor(SR * LEN);
const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

function add(i, s, pan) {
  L[i] += s * Math.cos(pan * Math.PI * 0.5);
  R[i] += s * Math.sin(pan * Math.PI * 0.5);
}

/** Felt piano: four partials, the upper ones dying faster. */
function piano(m, t0, dur, vel, pan) {
  const f = midi(m);
  const s0 = Math.floor(t0 * SR), s1 = Math.min(N, Math.floor((t0 + dur) * SR));
  const parts = [[1, 1, 1], [2, 0.22, 0.55], [3, 0.07, 0.35], [4.01, 0.025, 0.25]];
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR;
    let s = 0;
    for (const [h, a, dk] of parts) s += a * Math.sin(2 * Math.PI * f * h * t) * Math.exp(-t / (2.4 * dk));
    add(i, Math.tanh(s * vel * 0.9) * Math.min(1, t / 0.012), pan);
  }
}

/** Pad: two detuned sines and a soft octave, slow swell in and out. */
function pad(m, t0, dur, vel, pan) {
  const f = midi(m);
  const s0 = Math.floor(t0 * SR), s1 = Math.min(N, Math.floor((t0 + dur) * SR));
  const atk = Math.min(1.6, dur * 0.4), rel = Math.min(1.8, dur * 0.45);
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR;
    const env = Math.min(1, t / atk) * Math.min(1, (dur - t) / rel);
    const s = Math.sin(2 * Math.PI * f * 0.998 * t) + Math.sin(2 * Math.PI * f * 1.002 * t + 1) + 0.25 * Math.sin(2 * Math.PI * f * 2 * t);
    add(i, s * vel * env * 0.33, pan);
  }
}

/** Pluck: a bright, fast-decaying tone for the arpeggio. */
function pluck(m, t0, vel, pan) {
  const f = midi(m);
  const dur = 0.5;
  const s0 = Math.floor(t0 * SR), s1 = Math.min(N, Math.floor((t0 + dur) * SR));
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR;
    const s = Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t / 0.05) + 0.12 * Math.sin(2 * Math.PI * f * 3 * t) * Math.exp(-t / 0.03);
    add(i, s * vel * Math.exp(-t / 0.16) * Math.min(1, t / 0.004), pan);
  }
}

/** Sub: a round low sine on the downbeat. */
function sub(m, t0, dur, vel) {
  const f = midi(m);
  const s0 = Math.floor(t0 * SR), s1 = Math.min(N, Math.floor((t0 + dur) * SR));
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR;
    add(i, Math.sin(2 * Math.PI * f * t) * vel * Math.exp(-t / 1.1) * Math.min(1, t / 0.02), 0.5);
  }
}

// --- Opening: a held D minor question, a quiet pulse, a lift into the reveal.
[[38, 0.3], [50, 0.2], [53, 0.16], [57, 0.14], [60, 0.1]].forEach(([m, v], k) => pad(m, 0.2, REVEAL - 0.1, v, 0.3 + k * 0.1));
for (let t = 0.8; t < REVEAL - 1.0; t += 0.6) pluck(62, t, 0.05 + 0.04 * (t / REVEAL), 0.5 + (Math.round(t / 0.6) % 2 ? 0.2 : -0.2));
[[45, 6.2], [46, 8.2]].forEach(([m, t]) => piano(m + 12, t, 3, 0.2, 0.4));

// --- After the reveal: the loop. 100 bpm, one chord per two bars.
const BEAT = 0.6, BAR = BEAT * 4, CHORD = BAR * 2;
const chords = [
  { bass: 41, voice: [53, 57, 60, 64, 67], arp: [65, 69, 72, 76, 79, 76, 72, 69] }, // Fmaj9
  { bass: 45, voice: [52, 55, 60, 64], arp: [64, 67, 72, 76, 79, 76, 72, 67] },     // Am7
  { bass: 38, voice: [50, 53, 57, 60, 64], arp: [62, 65, 69, 72, 76, 72, 69, 65] }, // Dm9
  { bass: 46, voice: [53, 57, 60, 62, 65], arp: [65, 69, 70, 74, 77, 74, 70, 69] }, // Bbmaj7(9)
];
let t = REVEAL;
let ci = 0;
while (t < RESOLVE - 0.4) {
  const c = chords[ci % chords.length];
  const len = Math.min(CHORD, RESOLVE - t);
  const build = Math.min(1, (t - REVEAL) / 20); // the arpeggio grows in over the first twenty seconds
  c.voice.forEach((m, k) => pad(m, t, len + 0.6, 0.11, 0.25 + k * 0.12));
  c.voice.forEach((m, k) => piano(m, t + 0.07 * k, 3.6, 0.2 - k * 0.015, 0.3 + k * 0.1));
  sub(c.bass, t, 2.2, 0.32);
  sub(c.bass, t + BAR, 2.2, 0.24);
  for (let s = 0; s * BEAT / 2 < len - 0.05; s++) {
    const note = c.arp[s % c.arp.length];
    pluck(note, t + (s * BEAT) / 2, (0.05 + 0.07 * build) * (s % 2 ? 0.7 : 1), s % 2 ? 0.7 : 0.3);
  }
  t += CHORD;
  ci++;
}
// The answer at the end card: a wide Fmaj7, left to ring out.
[29, 41, 48, 52, 57, 64, 69, 72].forEach((m, k) => piano(m, RESOLVE + 0.08 * k, 7, k === 0 ? 0.5 : 0.28 - k * 0.02, 0.25 + k * 0.07));
[41, 53, 57, 60, 64].forEach((m, k) => pad(m, RESOLVE, LEN - RESOLVE, 0.12, 0.3 + k * 0.1));

// A small room: a few feedback taps, cross-fed between channels.
const taps = [[0.113, 0.28], [0.167, 0.22], [0.241, 0.16], [0.353, 0.1]];
const wetL = new Float32Array(N), wetR = new Float32Array(N);
for (const [d, g] of taps) {
  const o = Math.floor(d * SR);
  for (let i = o; i < N; i++) { wetL[i] += R[i - o] * g; wetR[i] += L[i - o] * g; }
}
for (let i = 0; i < N; i++) { L[i] += wetL[i]; R[i] += wetR[i]; }

// Soften the top, then master gain with a fade in and out.
function lp(buf, a) {
  let y = 0;
  for (let i = 0; i < buf.length; i++) { y += a * (buf[i] - y); buf[i] = y; }
}
lp(L, 0.45); lp(R, 0.45); lp(L, 0.6); lp(R, 0.6);
for (let i = 0; i < N; i++) {
  const tt = i / SR;
  const g = Math.min(1, tt / 1.0) * Math.min(1, Math.max(0, (LEN - tt) / 2.5));
  L[i] = Math.tanh(L[i] * 0.8) * g;
  R[i] = Math.tanh(R[i] * 0.8) * g;
}

let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const norm = 0.85 / peak;
const b = Buffer.alloc(44 + N * 4);
b.write("RIFF", 0); b.writeUInt32LE(36 + N * 4, 4); b.write("WAVE", 8);
b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
b.write("data", 36); b.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * norm)) * 32767), 44 + i * 4);
  b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * norm)) * 32767), 46 + i * 4);
}
writeFileSync(out, b);
console.log(`wrote ${out}: ${LEN}s, reveal ${REVEAL}s, resolve ${RESOLVE}s, peak ${peak.toFixed(2)}`);
void rand;
