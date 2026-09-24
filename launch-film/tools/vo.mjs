// Narration: one mp3 per scene from ElevenLabs, voice "Brian". Each line is
// sent with its neighbours as context so the read flows as one take. The
// takes are kept as recorded in audio-src/; the film plays them 5% quicker
// (ffmpeg atempo, pitch kept) from public/audio, matching VO_SPEED in
// src/theme.ts. The key is read from ~/.config/papermint/elevenlabs.key.
// Usage: node tools/vo.mjs [scene ...]   (no args = every scene)
//        node tools/vo.mjs --tempo       (re-derive public/audio from audio-src only)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

const VOICE = "nPczCjzI2devNBz1zQrb"; // Brian: deep, resonant, comforting
const MODEL = "eleven_multilingual_v2";
const KEY = readFileSync(`${homedir()}/.config/papermint/elevenlabs.key`, "utf8").trim();

export const LINES = {
  s1: "Every app sends email. Receipts. Magic links. Alerts. And every one of them runs through someone else's platform, at someone else's price.",
  s2: "Postey is the email platform you actually own.",
  s3: "It installs into your own Cloudflare account, in about five minutes. Workers, a database, storage and a queue. Nothing leaves your account.",
  s4: "Already on Resend? Change two lines, and your mail goes out from your own domain.",
  s5: "And the response is the truth: Cloudflare's real answer, straight from the request. Retry with the same key, and it's sent once. Never twice.",
  s6: "Then, replies come back. Threaded to the email they answer, attachments and all, the moment they land.",
  s6b: "Bring every domain you own. Unlimited domains, unlimited inboxes, and not a cent more for any of them.",
  s7: "Your agents can work the mailbox too. One key, and the built-in MCP server gives them the whole loop: send, read the reply, answer it.",
  s8: "Plus everything the raw API leaves out: an email log, templates, suppressions, signed webhooks, nightly backups, and one-click updates.",
  s9: "And the bill? You pay Cloudflare. Zero to Postey. No markup. No seats.",
  s10: "Postey. Own your email. All of it. Get started at postey dot app.",
};

const SPEED = 1.05;
const ids = Object.keys(LINES);
const args = process.argv.slice(2);
const tempoOnly = args.includes("--tempo");
const wanted = args.filter((a) => a !== "--tempo").length ? args.filter((a) => a !== "--tempo") : ids;

const tempo = (id) =>
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `audio-src/vo-${id}.mp3`, "-filter:a", `atempo=${SPEED}`, "-b:a", "128k", `public/audio/vo-${id}.mp3`]);

for (const id of wanted) {
  if (tempoOnly) {
    tempo(id);
    continue;
  }
  const i = ids.indexOf(id);
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": KEY, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({
      text: LINES[id],
      model_id: MODEL,
      previous_text: i > 0 ? LINES[ids[i - 1]] : undefined,
      next_text: i < ids.length - 1 ? LINES[ids[i + 1]] : undefined,
      voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.18, use_speaker_boost: true, speed: 1.0 },
    }),
  });
  if (!res.ok) {
    console.error(id, res.status, await res.text());
    process.exit(1);
  }
  writeFileSync(`audio-src/vo-${id}.mp3`, Buffer.from(await res.arrayBuffer()));
  tempo(id);
  console.log(`wrote vo-${id}.mp3`);
}
