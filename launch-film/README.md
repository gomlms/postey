# Postey launch film

A 90-second, 1920x1080 launch video built in Remotion, in the manner of the
PennyBook, Whittle and Sketchy films. Every screen is rebuilt in code
(src/ui.tsx, src/scenes.tsx) on Postey's own tokens, Inter and JetBrains
Mono: the wizard deploys into the account, the curl swaps two lines, the
reply threads in live, the agent calls its tools. Timing lives in
src/theme.ts; in-scene beats are keyed to the pauses in each narration clip.

Eleven scenes: the hook, the reveal, install, send, honest delivery, inbox,
domains & inboxes,
agents, the product layer, pricing, the end card.

Audio in public/audio: narration by ElevenLabs voice "Brian"
(nPczCjzI2devNBz1zQrb, eleven_multilingual_v2), one mp3 per scene
(`node tools/vo.mjs [s1 …]`, script in that file; takes kept in audio-src/, played 5% quicker); a synthesised bed
(`node tools/music.mjs 90 9.8 83.5 public/audio/bed.wav`); a whoosh and
impact (`node tools/sfx.mjs`); tap and tick effects from the PennyBook film.
The ElevenLabs key is read from ~/.config/papermint/elevenlabs.key, never
from the repo. The account is on the free plan (non-commercial): upgrade
before posting.

    npm install
    npm run render          # -> out/postey-launch.mp4
    ffmpeg -i out/postey-launch.mp4 -af loudnorm=I=-16:TP=-1.5:LRA=11 \
      -c:v copy -c:a aac -b:a 192k -movflags +faststart out/postey-launch-web.mp4

To check frames: `npx remotion still src/index.ts Launch out/stills/f-600.png
--frame=600`, then `bash tools/sheets.sh out/stills` for 2x2 contact sheets.
