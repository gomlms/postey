import React from "react";
import { AbsoluteFill, Audio, Easing, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { C, T, TOTAL_FRAMES, at, f } from "./theme";
import { Agents, Domains, EndCard, Hook, InboxScene, Install, Layer, Pricing, Resend, Reveal, Truth } from "./scenes";

/** A scene on its own clock, with a slow camera push and a short fade in from the cut. */
const Scene: React.FC<{ id: keyof typeof T; children: React.ReactNode; push?: number; fade?: boolean }> = ({ id, children, push = 0.03, fade = true }) => {
  const from = f(T[id].start);
  const len = f(T[id].end) - from;
  return (
    <Sequence from={from} durationInFrames={len} layout="none">
      <Camera len={len} push={push} fade={fade}>{children}</Camera>
    </Sequence>
  );
};

const Camera: React.FC<{ len: number; push: number; fade: boolean; children: React.ReactNode }> = ({ len, push, fade, children }) => {
  const frame = useCurrentFrame();
  const s = 1 + push * interpolate(frame, [0, len], [0, 1], { easing: Easing.inOut(Easing.sin) });
  const o = fade ? interpolate(frame, [0, 7], [0, 1], { extrapolateRight: "clamp" }) : 1;
  return <AbsoluteFill style={{ transform: `scale(${s})`, opacity: o }}>{children}</AbsoluteFill>;
};

const VO: React.FC<{ id: keyof typeof T }> = ({ id }) => (
  <Sequence from={f(T[id].vo)} layout="none">
    <Audio src={staticFile(`audio/vo-${id}.mp3`)} volume={1} />
  </Sequence>
);

const Sfx: React.FC<{ frame: number; name: string; volume?: number }> = ({ frame, name, volume = 0.3 }) => (
  <Sequence from={frame} layout="none">
    <Audio src={staticFile(`audio/sfx-${name}`)} volume={volume} />
  </Sequence>
);

/** Absolute frame of a scene-relative beat. */
const abs = (id: keyof typeof T, t: number) => f(T[id].start) + at(id, t);

export const Launch: React.FC = () => {
  const frame = useCurrentFrame();
  const fadeOut = interpolate(frame, [TOTAL_FRAMES - 24, TOTAL_FRAMES], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Scene id="s1"><Hook /></Scene>
      <Scene id="s2" push={0.05} fade={false}><Reveal /></Scene>
      <Scene id="s3"><Install /></Scene>
      <Scene id="s4"><Resend /></Scene>
      <Scene id="s5"><Truth /></Scene>
      <Scene id="s6"><InboxScene /></Scene>
      <Scene id="s6b"><Domains /></Scene>
      <Scene id="s7"><Agents /></Scene>
      <Scene id="s8" push={0.02}><Layer /></Scene>
      <Scene id="s9"><Pricing /></Scene>
      <Scene id="s10" push={0.02}><EndCard /></Scene>

      {/* Music bed, lower under the narration, up again for the end card. */}
      <Audio
        src={staticFile("audio/bed.wav")}
        volume={(fr) => interpolate(fr, [0, 20, f(T.s1.vo), f(T.s2.start), f(T.s2.start) + 20, f(T.s2.vo) + 70, f(T.s10.vo) + f(5.2), TOTAL_FRAMES], [0, 0.4, 0.15, 0.3, 0.4, 0.15, 0.15, 0.42], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
      />
      {(Object.keys(T) as (keyof typeof T)[]).map((id) => <VO key={id} id={id} />)}

      {/* Effects: the reveal lands on a swell, the rest is small and dry. */}
      <Sfx frame={f(T.s2.start) - 30} name="whoosh.wav" volume={0.5} />
      <Sfx frame={f(T.s2.start)} name="impact.wav" volume={0.55} />
      <Sfx frame={f(T.s10.start)} name="impact.wav" volume={0.35} />
      {[1.75, 2.55, 3.35].map((t) => <Sfx key={t} frame={abs("s1", t)} name="tap.mp3" volume={0.22} />)}
      {[3.87, 4.1, 4.33, 4.74, 5.98, 6.6].map((t) => <Sfx key={t} frame={abs("s3", t) + 12} name="tick.mp3" volume={0.2} />)}
      <Sfx frame={abs("s3", 7.27)} name="tick.mp3" volume={0.3} />
      <Sfx frame={abs("s5", 7.36)} name="tick.mp3" volume={0.28} />
      <Sfx frame={abs("s6", 0.2)} name="tick.mp3" volume={0.3} />
      {[6.9, 7.72, 9.0].map((t) => <Sfx key={t} frame={abs("s7", t)} name="tap.mp3" volume={0.22} />)}
      {[2.8, 4.1, 4.85, 5.95, 7.15, 8.4].map((t) => <Sfx key={t} frame={abs("s8", t)} name="tap.mp3" volume={0.18} />)}
      {[0, 1, 2, 3, 4, 5].map((i) => <Sfx key={i} frame={abs("s6b", 0.15) + i * 6} name="tap.mp3" volume={0.14} />)}
      <Sfx frame={abs("s6b", 5.17)} name="impact.wav" volume={0.18} />
      <Sfx frame={abs("s9", 2.75) + 10} name="impact.wav" volume={0.18} />

      <AbsoluteFill style={{ background: C.paper, opacity: 1 - fadeOut, pointerEvents: "none" }} />
    </AbsoluteFill>
  );
};
