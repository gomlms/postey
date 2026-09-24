// Two transition effects, synthesised: a filtered-noise whoosh that swells
// into the reveal (1 s), and a soft low impact with a short air tail (2 s).
// Usage: node tools/sfx.mjs   -> public/audio/sfx-whoosh.wav, sfx-impact.wav
import { writeFileSync } from "node:fs";

const SR = 44100;
let seed = 11;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

function wav(path, L, R) {
  const N = L.length;
  let peak = 0;
  for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const norm = 0.9 / peak;
  const b = Buffer.alloc(44 + N * 4);
  b.write("RIFF", 0); b.writeUInt32LE(36 + N * 4, 4); b.write("WAVE", 8);
  b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) {
    b.writeInt16LE(Math.round(L[i] * norm * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(R[i] * norm * 32767), 46 + i * 4);
  }
  writeFileSync(path, b);
  console.log(`wrote ${path}`);
}

// Whoosh: noise through a one-pole low-pass whose cutoff rises, swelling to the cut.
{
  const len = 1.0, N = Math.floor(SR * len);
  const L = new Float32Array(N), R = new Float32Array(N);
  let yl = 0, yr = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SR, p = t / len;
    const a = 0.01 + 0.25 * p * p;
    yl += a * (noise() - yl);
    yr += a * (noise() - yr);
    const env = Math.pow(p, 2.2) * Math.min(1, (len - t) / 0.04);
    L[i] = yl * env * (1 - 0.3 * p);
    R[i] = yr * env * (0.7 + 0.3 * p);
  }
  wav("public/audio/sfx-whoosh.wav", L, R);
}

// Impact: a sine dropping from 90 Hz to 42 Hz, plus a low-passed burst of air.
{
  const len = 2.0, N = Math.floor(SR * len);
  const L = new Float32Array(N), R = new Float32Array(N);
  let ph = 0, y = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const fq = 42 + 48 * Math.exp(-t / 0.08);
    ph += (2 * Math.PI * fq) / SR;
    const body = Math.sin(ph) * Math.exp(-t / 0.45) * Math.min(1, t / 0.003);
    y += 0.08 * (noise() - y);
    const air = y * Math.exp(-t / 0.35) * 0.6;
    L[i] = Math.tanh(body * 1.4) + air;
    R[i] = Math.tanh(body * 1.4) + air * 0.9;
  }
  wav("public/audio/sfx-impact.wav", L, R);
}
