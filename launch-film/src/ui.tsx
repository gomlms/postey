import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C, F } from "./theme";

/* ---------- Motion ---------- */

/** 0→1 over [from, to] frames, clamped, with a soft ease. */
export const ramp = (frame: number, from: number, to: number, easing = Easing.out(Easing.cubic)) =>
  interpolate(frame, [from, to], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing });

export const useSpring = (delay: number, config = { damping: 200, stiffness: 120, mass: 0.9 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  // Nothing before its moment: a spring asked early would already be moving.
  return frame < delay ? 0 : spring({ frame: frame - delay, fps, config });
};

export const POP = { damping: 14, stiffness: 170, mass: 0.7 };

/** A block that fades and rises in at `delay` frames, sharpening out of a slight blur. */
export const Rise: React.FC<{ delay: number; style?: React.CSSProperties; children: React.ReactNode; distance?: number }> = ({
  delay,
  style,
  children,
  distance = 30,
}) => {
  const p = useSpring(delay);
  return (
    <div style={{ ...style, opacity: p, transform: `translateY(${(1 - p) * distance}px)`, filter: p < 0.99 ? `blur(${(1 - p) * 6}px)` : undefined }}>
      {children}
    </div>
  );
};

/** A block that springs in from a smaller scale, for things that arrive. */
export const Pop: React.FC<{ delay: number; style?: React.CSSProperties; children: React.ReactNode; from?: number; origin?: string }> = ({
  delay,
  style,
  children,
  from = 0.82,
  origin = "center",
}) => {
  const p = useSpring(delay, POP);
  return <div style={{ ...style, opacity: Math.min(1, p * 1.4), transform: `scale(${from + (1 - from) * p})`, transformOrigin: origin }}>{children}</div>;
};

/** Text typed out character by character between two frames; untyped letters keep their room. */
export const Typed: React.FC<{ text: string; from: number; to: number; caret?: boolean; caretColor?: string }> = ({ text, from, to, caret, caretColor = C.accent }) => {
  const frame = useCurrentFrame();
  const n = Math.round(interpolate(frame, [from, to], [0, text.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const typing = frame >= from && frame < to + 20;
  return (
    <>
      {text.slice(0, n)}
      {caret && typing && <span style={{ color: caretColor, opacity: frame % 16 < 9 ? 1 : 0 }}>▍</span>}
      <span style={{ opacity: 0 }}>{text.slice(n)}</span>
    </>
  );
};

/* ---------- Type ---------- */

export const Display: React.FC<{ size: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ size, style, children }) => (
  <div style={{ fontFamily: F.sans, fontWeight: 600, fontSize: size, lineHeight: 1.02, letterSpacing: "-0.035em", color: C.ink, ...style }}>{children}</div>
);

export const Sub: React.FC<{ style?: React.CSSProperties; children: React.ReactNode }> = ({ style, children }) => (
  <div style={{ fontFamily: F.sans, fontSize: 34, lineHeight: 1.4, letterSpacing: "-0.01em", color: C.inkSoft, ...style }}>{children}</div>
);

/** The site's chapter kicker: "03 · Inbox". */
export const Kicker: React.FC<{ n: string; label: string; light?: boolean; style?: React.CSSProperties }> = ({ n, label, light, style }) => (
  <div style={{ fontFamily: F.mono, fontSize: 22, fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", color: light ? "rgba(242,239,233,0.55)" : C.inkSoft, ...style }}>
    <span style={{ color: C.accent }}>{n}</span> · {label}
  </div>
);

export const Eyebrow: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ fontFamily: F.sans, fontWeight: 600, fontSize: 12, letterSpacing: "0.06em", textTransform: "uppercase", color: C.inkSoft, ...style }}>{children}</div>
);

/* ---------- The Postey mark ---------- */

/**
 * The logo (apps/home/web/public/logo.svg) with its parts on their own
 * clocks: the envelope arrives, the flap folds in, the two speed lines trail.
 */
export const Mark: React.FC<{ size: number; p?: number; flap?: number; lines?: number; color?: string; stroke?: string; style?: React.CSSProperties }> = ({
  size,
  p = 1,
  flap = 1,
  lines = 1,
  color = C.accent,
  stroke = "#FFFFFF",
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ overflow: "visible", ...style }}>
    <g opacity={lines} transform={`translate(${(1 - lines) * 10} 0)`}>
      <rect x={3 + (1 - lines) * 8} y="23" width={14 * lines} height="6" rx="3" fill={color} />
      <rect x={8 + (1 - lines) * 6} y="35" width={9 * lines} height="6" rx="3" fill={color} />
    </g>
    <g transform={`translate(40 32) scale(${p}) translate(-40 -32)`}>
      <rect x="19" y="15" width="42" height="34" rx="8" fill={color} />
      <path d="M26.5 23.5 L40 34 L53.5 23.5" stroke={stroke} strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - flap} />
    </g>
  </svg>
);

/* ---------- Icons (lucide shapes, as the dashboard uses) ---------- */

const ICONS: Record<string, React.ReactNode> = {
  check: <path d="M20 6 9 17l-5-5" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 5L2 7" /></>,
  send: <path d="m22 2-7 20-4-9-9-4zM22 2 11 13" />,
  globe: <><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" /></>,
  gauge: <><path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /></>,
  template: <><rect x="3" y="3" width="18" height="7" rx="1" /><rect x="3" y="14" width="9" height="7" rx="1" /><rect x="16" y="14" width="5" height="7" rx="1" /></>,
  shield: <><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m4 4 16 16" /></>,
  inbox: <><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></>,
  key: <><circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3" /></>,
  webhook: <><path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" /><path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06" /><path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8" /></>,
  plug: <><path d="M12 22v-5M9 8V2M15 8V2" /><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z" /></>,
  paperclip: <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />,
  lock: <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>,
  database: <><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M3 5v14a9 3 0 0 0 18 0V5" /><path d="M3 12a9 3 0 0 0 18 0" /></>,
  box: <><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><path d="m3.3 7 8.7 5 8.7-5M12 22V12" /></>,
  layers: <><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" /><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /></>,
  zap: <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />,
  cloud: <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />,
  archive: <><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" /></>,
  refresh: <><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" /></>,
  list: <><path d="M3 12h.01M3 18h.01M3 6h.01M8 12h13M8 18h13M8 6h13" /></>,
  user: <><circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  receipt: <><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" /><path d="M16 8h-6M16 12h-6M13 16h-3" /></>,
  link: <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>,
  alert: <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4M12 17h.01" /></>,
  file: <><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /></>,
  cpu: <><rect x="4" y="4" width="16" height="16" rx="2" /><rect x="9" y="9" width="6" height="6" /><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2" /></>,
};

export const Icon: React.FC<{ name: string; size: number; color?: string; stroke?: number; style?: React.CSSProperties }> = ({ name, size, color = C.ink, stroke = 2, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, ...style }}>
    {ICONS[name]}
  </svg>
);

/* ---------- Surfaces ---------- */

export const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ background: C.card, border: `1px solid ${C.lineSoft}`, borderRadius: 22, boxShadow: "0 1px 2px rgba(30,25,18,0.04), 0 30px 60px -28px rgba(30,25,18,0.28)", ...style }}>
    {children}
  </div>
);

const STATUS: Record<string, [string, string]> = {
  delivered: [C.okSoft, C.ok],
  sent: [C.okSoft, C.ok],
  received: [C.accentSoft, C.accentDeep],
  bounced: [C.badSoft, C.bad],
  suppressed: [C.warnSoft, C.warn],
  deferred: [C.warnSoft, C.warn],
  new: [C.accent, "#fff"],
};

export const Badge: React.FC<{ status: string; size?: number; style?: React.CSSProperties }> = ({ status, size = 11.5, style }) => {
  const [bg, fg] = STATUS[status] ?? ["rgba(17,17,17,0.08)", C.inkSoft];
  return (
    <span style={{ display: "inline-block", borderRadius: 99, padding: `${size * 0.22}px ${size * 0.85}px`, fontFamily: F.sans, fontSize: size, fontWeight: 600, background: bg, color: fg, whiteSpace: "nowrap", ...style }}>
      {status}
    </span>
  );
};

/** A browser window, drawn flat, with the dashboard's URL. */
export const Browser: React.FC<{ url: string; style?: React.CSSProperties; children: React.ReactNode; width: number; height: number }> = ({ url, style, children, width, height }) => (
  <div style={{ position: "absolute", width, height, borderRadius: 18, overflow: "hidden", background: C.paper, border: "1px solid rgba(17,17,17,0.12)", boxShadow: "0 50px 100px -40px rgba(30,25,18,0.45), 0 2px 6px rgba(30,25,18,0.06)", ...style }}>
    <div style={{ height: 46, background: C.paperDeep, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, padding: "0 18px" }}>
      {["#ff5f57", "#febc2e", "#28c840"].map((c) => <span key={c} style={{ width: 13, height: 13, borderRadius: 7, background: c }} />)}
      <div style={{ marginLeft: 22, flex: 1, maxWidth: 520, height: 28, borderRadius: 8, background: C.card, border: `1px solid ${C.lineSoft}`, display: "flex", alignItems: "center", gap: 8, padding: "0 12px", fontFamily: F.sans, fontSize: 14, color: C.inkSoft }}>
        <Icon name="lock" size={13} color={C.inkSoft} />
        {url}
      </div>
    </div>
    <div style={{ position: "absolute", top: 46, left: 0, right: 0, bottom: 0 }}>{children}</div>
  </div>
);

/** The site's dark terminal: ink-deep, cream text, coral highlights. */
export const Terminal: React.FC<{ title?: string; style?: React.CSSProperties; children: React.ReactNode; size?: number }> = ({ title, style, children, size = 22 }) => (
  <div style={{ position: "absolute", borderRadius: 20, overflow: "hidden", background: C.inkDeep, border: "1px solid rgba(242,239,233,0.1)", boxShadow: "0 50px 100px -40px rgba(20,16,12,0.6)", ...style }}>
    <div style={{ height: 48, display: "flex", alignItems: "center", gap: 8, padding: "0 20px", borderBottom: "1px solid rgba(242,239,233,0.08)" }}>
      {[0, 1, 2].map((i) => <span key={i} style={{ width: 12, height: 12, borderRadius: 6, background: "rgba(242,239,233,0.18)" }} />)}
      {title && <span style={{ marginLeft: 14, fontFamily: F.mono, fontSize: 15, color: "rgba(242,239,233,0.45)" }}>{title}</span>}
    </div>
    <div style={{ padding: "22px 28px", fontFamily: F.mono, fontSize: size, lineHeight: 1.62, color: C.cream, whiteSpace: "pre" }}>{children}</div>
  </div>
);

/** A soft radial glow for grounds, so flat colour reads as lit rather than filled. */
export const Glow: React.FC<{ color: string; x: number; y: number; r: number; opacity?: number }> = ({ color, x, y, r, opacity = 1 }) => (
  <div style={{ position: "absolute", left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: "50%", background: `radial-gradient(circle, ${color} 0%, transparent 70%)`, opacity, pointerEvents: "none" }} />
);

/** Faint dot grid, the texture behind the dark and linen grounds. */
export const Grid: React.FC<{ color?: string; opacity?: number }> = ({ color = "rgba(17,17,17,0.07)", opacity = 1 }) => (
  <div style={{ position: "absolute", inset: 0, opacity, backgroundImage: `radial-gradient(${color} 1.4px, transparent 1.4px)`, backgroundSize: "34px 34px", pointerEvents: "none" }} />
);
