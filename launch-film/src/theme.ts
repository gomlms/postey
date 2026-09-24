import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

/** The dashboard's and postey.app's own faces: Inter for everything, JetBrains Mono for code. */
const inter = loadInter("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] });
const mono = loadMono("normal", { weights: ["400", "500", "700"], subsets: ["latin"] });

/** Postey's palette (apps/platform/web/src/styles/index.css): linen grounds, ink, Neon Coral. */
export const C = {
  paper: "#f6f2ec",
  paperDeep: "#eee8de",
  paperDeeper: "#e5ddcf",
  card: "#fbf8f3",
  ink: "#111111",
  inkDeep: "#1c1916",
  inkSoft: "#64615c",
  line: "#d8d1c8",
  lineSoft: "#e7dfd2",
  cream: "#f2efe9",
  accent: "#ff4d6d",
  accentDeep: "#e63757",
  accentSoft: "#ffe8ed",
  codePink: "#ff8fa3",
  ok: "#1a7f4e",
  okSoft: "#e3f2e9",
  warn: "#9a6700",
  warnSoft: "#f7ecd4",
  bad: "#b42318",
  badSoft: "#f9e3e1",
  // Cloudflare's orange, for the account boundary only.
  cf: "#f38020",
};

export const F = {
  sans: `${inter.fontFamily}, ui-sans-serif, system-ui, sans-serif`,
  mono: `${mono.fontFamily}, ui-monospace, monospace`,
};

export const FPS = 30;
export const W = 1920;
export const H = 1080;

/** The narration plays 5% quicker than recorded (tools/vo.mjs). */
export const VO_SPEED = 1.05;

/**
 * Scene boundaries in seconds; each line of narration starts a beat after its
 * cut. In-scene beats are keyed to the pauses in each narration clip as
 * recorded (found with ffmpeg silencedetect on audio-src/), so the picture
 * moves on the words.
 */
export const T = {
  s1: { start: 0, end: 9.8, vo: 0.8 },
  s2: { start: 9.8, end: 13.6, vo: 10.25 },
  s3: { start: 13.6, end: 23.4, vo: 13.95 },
  s4: { start: 23.4, end: 29.4, vo: 23.75 },
  s5: { start: 29.4, end: 39.8, vo: 29.7 },
  s6: { start: 39.8, end: 47.5, vo: 40.15 },
  s6b: { start: 47.5, end: 55.5, vo: 47.85 },
  s7: { start: 55.5, end: 65.9, vo: 55.85 },
  s8: { start: 65.9, end: 76.1, vo: 66.25 },
  s9: { start: 76.1, end: 83.0, vo: 76.45 },
  s10: { start: 83.0, end: 90.0, vo: 83.6 },
};
export const TOTAL_FRAMES = Math.round(T.s10.end * FPS);
export const f = (seconds: number) => Math.round(seconds * FPS);

/** Frames into a scene at which its narration reaches `t` seconds into the recorded clip. */
export const at = (scene: keyof typeof T, t: number) => Math.round((T[scene].vo - T[scene].start + t / VO_SPEED) * FPS);
