import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { C, F, at } from "./theme";
import { Badge, Browser, Card, Display, Eyebrow, Glow, Grid, Icon, Kicker, Mark, Pop, Rise, Sub, Terminal, Typed, POP, ramp, useSpring } from "./ui";

const LEFT = 140;

/* ======================================================================
 * 1 · Every app sends email, through someone else's platform.
 * ==================================================================== */

const NOTES = [
  { icon: "receipt", from: "Acme", subject: "Your receipt · Order #1042", at: at("s1", 1.75) },
  { icon: "link", from: "Acme", subject: "Your sign-in link", at: at("s1", 2.55) },
  { icon: "alert", from: "Acme Alerts", subject: "Checkout errors up 4×", at: at("s1", 3.35) },
];

const Note: React.FC<{ n: (typeof NOTES)[number]; i: number; gather: number }> = ({ n, i, gather }) => {
  const frame = useCurrentFrame();
  const p = useSpring(n.at, POP);
  const x0 = 200 + i * 520;
  const y0 = 470 + Math.sin((frame + i * 30) / 26) * 6;
  const x = interpolate(gather, [0, 1], [x0, 960 - 230]);
  const y = interpolate(gather, [0, 1], [y0, 760]);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: 480, opacity: Math.min(1, p * 1.3) * (1 - ramp(gather, 0.7, 1, Easing.linear)), transform: `scale(${(0.85 + 0.15 * p) * (1 - gather * 0.55)})` }}>
      <Card style={{ display: "flex", alignItems: "center", gap: 18, padding: "20px 24px", borderRadius: 24 }}>
        <div style={{ width: 58, height: 58, borderRadius: 16, background: C.accentSoft, display: "grid", placeItems: "center" }}>
          <Icon name={n.icon} size={30} color={C.accentDeep} />
        </div>
        <div style={{ flex: 1, minWidth: 0, fontFamily: F.sans }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 19, color: C.inkSoft }}>
            <span style={{ fontWeight: 600, color: C.ink }}>{n.from}</span>
            <span>now</span>
          </div>
          <div style={{ fontSize: 24, fontWeight: 500, color: C.ink, marginTop: 2, whiteSpace: "nowrap" }}>{n.subject}</div>
        </div>
      </Card>
    </div>
  );
};

export const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const lift = ramp(frame, at("s1", 1.35), at("s1", 1.95), Easing.inOut(Easing.cubic));
  const platformAt = at("s1", 4.5);
  const gather = ramp(frame, platformAt + 14, platformAt + 44, Easing.inOut(Easing.cubic));
  const priceAt = at("s1", 6.8);
  const bill = Math.round(interpolate(ramp(frame, priceAt, priceAt + 60, Easing.out(Easing.quad)), [0, 1], [0, 1284]));
  const box = useSpring(platformAt, { damping: 18, stiffness: 110, mass: 1 });
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Grid />
      <Glow color="rgba(255,77,109,0.10)" x={960} y={540} r={900} />
      <div style={{ position: "absolute", left: 0, right: 0, top: interpolate(lift, [0, 1], [420, 170]), textAlign: "center", opacity: 1 - 0.55 * ramp(frame, platformAt, platformAt + 20) }}>
        <Display size={interpolate(lift, [0, 1], [150, 110])}>
          <Typed text="Every app sends email." from={4} to={at("s1", 1.1)} />
        </Display>
      </div>
      {NOTES.map((n, i) => <Note key={n.subject} n={n} i={i} gather={gather} />)}
      {/* Someone else's platform: the dark box they all disappear into. */}
      <div style={{ position: "absolute", left: 960 - 470, top: 660, width: 940, height: 210, opacity: Math.min(1, box * 1.3), transform: `translateY(${(1 - box) * 60}px) scale(${0.94 + 0.06 * box})` }}>
        <div style={{ position: "absolute", inset: 0, borderRadius: 30, background: "#2a2622", boxShadow: "0 60px 120px -50px rgba(20,16,12,0.7)", padding: "36px 44px", fontFamily: F.sans, color: C.cream }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 52, height: 52, borderRadius: 14, background: "rgba(242,239,233,0.1)", display: "grid", placeItems: "center" }}>
              <Icon name="box" size={28} color="rgba(242,239,233,0.7)" />
            </div>
            <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.02em" }}>Someone else's platform</div>
          </div>
          <div style={{ display: "flex", gap: 14, marginTop: 30 }}>
            {["per-email markup", "per-seat pricing", "your mail, their servers"].map((t, i) => {
              const p = ramp(frame, priceAt + 4 + i * 8, priceAt + 16 + i * 8);
              return (
                <span key={t} style={{ fontSize: 22, fontWeight: 500, padding: "10px 18px", borderRadius: 99, border: "1px solid rgba(242,239,233,0.16)", color: "rgba(242,239,233,0.8)", opacity: p, transform: `translateY(${(1 - p) * 10}px)` }}>
                  {t}
                </span>
              );
            })}
          </div>
          <div style={{ position: "absolute", right: 44, top: 30, textAlign: "right", opacity: ramp(frame, priceAt, priceAt + 10) }}>
            <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "rgba(242,239,233,0.5)" }}>This month</div>
            <div style={{ fontFamily: F.mono, fontSize: 52, fontWeight: 700, color: C.codePink }}>${bill.toLocaleString("en-US")}</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 2 · Postey is the email platform you actually own.
 * ==================================================================== */

export const Reveal: React.FC = () => {
  const frame = useCurrentFrame();
  const p = useSpring(2, { damping: 11, stiffness: 150, mass: 0.8 });
  const flap = ramp(frame, 10, 26, Easing.inOut(Easing.cubic));
  const lines = ramp(frame, 14, 30);
  const word = useSpring(12, { damping: 200, stiffness: 110, mass: 1 });
  const wipe = ramp(frame, 0, 12, Easing.out(Easing.cubic));
  return (
    <AbsoluteFill style={{ background: C.accent, overflow: "hidden" }}>
      {/* The coral closes in from the edges, an iris onto the mark. */}
      <div style={{ position: "absolute", inset: 0, background: C.paper, clipPath: `circle(${(1 - wipe) * 120}% at 50% 50%)` }} />
      <Glow color="rgba(255,255,255,0.28)" x={960} y={420} r={800} />
      <Glow color="rgba(230,55,87,0.55)" x={1700} y={1100} r={700} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 300, display: "flex", justifyContent: "center", alignItems: "center", gap: 40 }}>
        <Mark size={250} p={p} flap={flap} lines={lines} color="#ffffff" stroke={C.accent} />
        <div style={{ overflow: "hidden", paddingRight: 10 }}>
          <div style={{ fontFamily: F.sans, fontWeight: 700, fontSize: 210, letterSpacing: "-0.055em", color: "#fff", lineHeight: 1, transform: `translateX(${(1 - word) * -120}px)`, opacity: word }}>
            Postey
          </div>
        </div>
      </div>
      <Rise delay={at("s2", 0.9)} style={{ position: "absolute", left: 0, right: 0, top: 650, textAlign: "center" }}>
        <div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 60, letterSpacing: "-0.025em", color: "#fff" }}>
          The email platform you actually own.
        </div>
      </Rise>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 3 · Installed in your own Cloudflare account.
 * ==================================================================== */

const RESOURCES = [
  { icon: "zap", title: "send Worker", sub: "acme-send", t: 3.87 },
  { icon: "gauge", title: "api Worker", sub: "acme-api", t: 4.1 },
  { icon: "inbox", title: "inbound Worker", sub: "acme-inbound", t: 4.33 },
  { icon: "database", title: "D1 database", sub: "acme-db", t: 4.74 },
  { icon: "archive", title: "R2 bucket", sub: "acme-bodies", t: 5.98 },
  { icon: "layers", title: "Events queue", sub: "acme-events", t: 6.6 },
];

const Resource: React.FC<{ r: (typeof RESOURCES)[number] }> = ({ r }) => {
  const frame = useCurrentFrame();
  const inAt = at("s3", r.t);
  const tick = ramp(frame, inAt + 12, inAt + 20);
  return (
    <Pop delay={inAt} from={0.7}>
      <div style={{ background: C.card, border: `1px solid ${C.lineSoft}`, borderRadius: 20, padding: "22px 22px", height: 150, boxShadow: "0 14px 30px -18px rgba(30,25,18,0.3)", position: "relative", fontFamily: F.sans }}>
        <div style={{ width: 50, height: 50, borderRadius: 14, background: C.accentSoft, display: "grid", placeItems: "center" }}>
          <Icon name={r.icon} size={26} color={C.accentDeep} />
        </div>
        <div style={{ fontSize: 24, fontWeight: 600, marginTop: 16, color: C.ink }}>{r.title}</div>
        <div style={{ fontFamily: F.mono, fontSize: 17, color: C.inkSoft, marginTop: 2 }}>{r.sub}</div>
        <div style={{ position: "absolute", top: 20, right: 20, width: 32, height: 32, borderRadius: 16, background: C.okSoft, display: "grid", placeItems: "center", opacity: tick, transform: `scale(${0.5 + 0.5 * tick})` }}>
          <Icon name="check" size={20} color={C.ok} stroke={3} />
        </div>
      </div>
    </Pop>
  );
};

export const Install: React.FC = () => {
  const frame = useCurrentFrame();
  const progress = ramp(frame, at("s3", 3.6), at("s3", 7.2), Easing.inOut(Easing.quad));
  const done = ramp(frame, at("s3", 7.2), at("s3", 7.5));
  const sealAt = at("s3", 7.78);
  const seal = useSpring(sealAt, { damping: 16, stiffness: 140, mass: 0.8 });
  const steps = ["Checking your account", "Creating the D1 database", "Deploying Workers", "Creating the R2 bucket", "Creating the events queue", "Running a health check"];
  const step = steps[Math.min(steps.length - 1, Math.floor(progress * steps.length))];
  return (
    <AbsoluteFill style={{ background: C.paperDeep }}>
      <Grid />
      <Glow color={`rgba(255,77,109,${0.16 * seal})`} x={1390} y={540} r={700} />
      <Rise delay={6} style={{ position: "absolute", left: LEFT, top: 200 }}>
        <Kicker n="01" label="Install" />
      </Rise>
      <Rise delay={10} style={{ position: "absolute", left: LEFT, top: 250, width: 800 }}>
        <Display size={92}>Installed in your own Cloudflare account.</Display>
      </Rise>
      <Rise delay={at("s3", 2.3)} style={{ position: "absolute", left: LEFT, top: 590, width: 700 }}>
        <Sub>Sign in with Cloudflare and the wizard does the rest, in about <b style={{ color: C.ink, fontWeight: 600 }}>five minutes</b>.</Sub>
      </Rise>
      <Rise delay={sealAt + 6} style={{ position: "absolute", left: LEFT, top: 790, display: "flex", alignItems: "center", gap: 16 }}>
        <div style={{ width: 56, height: 56, borderRadius: 28, background: C.accent, display: "grid", placeItems: "center" }}>
          <Icon name="lock" size={28} color="#fff" stroke={2.4} />
        </div>
        <span style={{ fontFamily: F.sans, fontSize: 38, fontWeight: 600, letterSpacing: "-0.02em", color: C.ink }}>Nothing leaves your account.</span>
      </Rise>

      {/* The account: a boundary drawn around everything the wizard creates. */}
      <Pop delay={14} from={0.94} style={{ position: "absolute", left: 1000, top: 140, width: 800, height: 800 }}>
        <div style={{ position: "absolute", inset: 0, borderRadius: 36, border: `${2 + seal * 2}px ${seal > 0.5 ? "solid" : "dashed"} ${seal > 0.02 ? C.accent : "rgba(17,17,17,0.22)"}`, background: `rgba(251,248,243,${0.5 + 0.2 * seal})`, boxShadow: seal > 0 ? `0 0 0 ${seal * 14}px rgba(255,77,109,0.10)` : undefined }} />
        <div style={{ position: "absolute", left: 36, top: -24, display: "flex", alignItems: "center", gap: 12, background: C.paperDeep, padding: "6px 16px", borderRadius: 99, fontFamily: F.sans, fontSize: 24, fontWeight: 600, color: C.ink }}>
          <Icon name="cloud" size={28} color={C.cf} stroke={2.2} />
          acme · your Cloudflare account
        </div>
        <div style={{ position: "absolute", left: 40, right: 40, top: 56 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontFamily: F.sans, fontSize: 21, color: C.inkSoft, opacity: ramp(frame, at("s3", 3.4), at("s3", 3.8)) }}>
            <span>{done > 0.5 ? "Postey v0.0.52 deployed" : step + "…"}</span>
            <span style={{ fontFamily: F.mono }}>{Math.round(progress * 100)}%</span>
          </div>
          <div style={{ height: 10, borderRadius: 5, background: C.lineSoft, marginTop: 12, overflow: "hidden", opacity: ramp(frame, at("s3", 3.4), at("s3", 3.8)) }}>
            <div style={{ width: `${progress * 100}%`, height: "100%", borderRadius: 5, background: done > 0.5 ? C.ok : C.accent }} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginTop: 34 }}>
            {RESOURCES.map((r) => <Resource key={r.title} r={r} />)}
          </div>
        </div>
        <Pop delay={at("s3", 7.27)} style={{ position: "absolute", left: 0, right: 0, bottom: 40, display: "flex", justifyContent: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, background: C.okSoft, color: C.ok, borderRadius: 99, padding: "14px 28px", fontFamily: F.sans, fontSize: 26, fontWeight: 600 }}>
            <Icon name="check" size={26} color={C.ok} stroke={3} /> Deployed · health check passed
          </div>
        </Pop>
      </Pop>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 4 · Already on Resend? Change two lines.
 * ==================================================================== */

/** One changed span: the old value strikes and fades, the new one types in, in coral. */
const Swap: React.FC<{ from: string; to: string; t: number }> = ({ from, to, t }) => {
  const frame = useCurrentFrame();
  const out = ramp(frame, t, t + 8);
  const typed = Math.round(interpolate(frame, [t + 8, t + 22], [0, to.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  if (frame < t + 8) {
    return <span style={{ textDecoration: out > 0 ? "line-through" : "none", textDecorationColor: C.codePink, opacity: 1 - out * 0.6 }}>{from}</span>;
  }
  return <span style={{ color: C.codePink, background: "rgba(255,143,163,0.14)", borderRadius: 6 }}>{to.slice(0, typed)}</span>;
};

export const Resend: React.FC = () => {
  const frame = useCurrentFrame();
  const changeAt = at("s4", 1.6);
  const outAt = at("s4", 2.8);
  const mail = useSpring(outAt, { damping: 18, stiffness: 120, mass: 0.9 });
  const dim = "rgba(242,239,233,0.5)";
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Grid />
      <Rise delay={6} style={{ position: "absolute", left: LEFT, top: 300 }}>
        <Kicker n="02" label="Send" />
      </Rise>
      <Rise delay={10} style={{ position: "absolute", left: LEFT, top: 350, width: 860 }}>
        <Display size={84}>Already on Resend?</Display>
      </Rise>
      <Rise delay={changeAt - 4} style={{ position: "absolute", left: LEFT, top: 445, width: 860 }}>
        <Display size={84} style={{ color: C.accent }}>Change two lines.</Display>
      </Rise>
      <Rise delay={outAt} style={{ position: "absolute", left: LEFT, top: 590, width: 680 }}>
        <Sub>Your code stays as it is. Your mail goes out from your own domain.</Sub>
      </Rise>

      <Pop delay={4} from={0.95} style={{ position: "absolute", left: 1010, top: 150, width: 800 }}>
        <Terminal title="send.sh" style={{ position: "relative", width: 800 }} size={21}>
          {"curl "}<Swap from="https://api.resend.com" to="https://acme-send.acme.workers.dev" t={changeAt} />{"/emails \\\n"}
          {'  -H "Authorization: Bearer '}<Swap from="re_8Hc2…" to="pk_live_…" t={changeAt + 12} />{'" \\\n'}
          <span style={{ color: dim }}>{'  -H "Content-Type: application/json" \\\n'}</span>
          {"  -d '{\n"}
          {'    "from": "Acme <hello@acme.com>",\n'}
          {'    "to": ["jane@customer.io"],\n'}
          {'    "subject": "Your receipt",\n'}
          {'    "html": "<h1>Thanks!</h1>"\n'}
          {"  }'"}
        </Terminal>
      </Pop>

      {/* The email, out of the terminal and into an inbox. */}
      <div style={{ position: "absolute", left: 1040, top: 700, width: 740, opacity: Math.min(1, mail * 1.3), transform: `translateY(${(1 - mail) * -90}px) scale(${0.9 + 0.1 * mail})` }}>
        <Card style={{ padding: "26px 30px", fontFamily: F.sans }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 54, height: 54, borderRadius: 27, background: C.ink, color: C.cream, display: "grid", placeItems: "center", fontWeight: 700, fontSize: 24 }}>A</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 22, color: C.inkSoft }}>
                <b style={{ color: C.ink }}>Acme</b> &lt;hello@<span style={{ color: C.accentDeep, fontWeight: 600 }}>acme.com</span>&gt;
              </div>
              <div style={{ fontSize: 28, fontWeight: 600, color: C.ink, marginTop: 2 }}>Your receipt</div>
            </div>
            <div style={{ opacity: ramp(frame, outAt + 22, outAt + 30) }}>
              <Badge status="delivered" size={20} />
            </div>
          </div>
        </Card>
      </div>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 5 · The response is the truth.
 * ==================================================================== */

const CODES = [
  { code: "200", label: "Accepted", body: "The id is real. It's on its way.", fg: C.ok, bg: C.okSoft },
  { code: "429", label: "Retry-After", body: "Cloudflare's daily cap. Back off.", fg: C.warn, bg: C.warnSoft },
  { code: "422", label: "Suppressed", body: "Bounced before. Never billed.", fg: C.bad, bg: C.badSoft },
];

export const Truth: React.FC = () => {
  const frame = useCurrentFrame();
  const answerAt = at("s5", 2.0);
  const retryAt = at("s5", 5.45);
  const onceAt = at("s5", 7.36);
  const neverAt = at("s5", 8.8);
  const faint = "rgba(242,239,233,0.45)";
  const req = 'curl …/emails -H "Idempotency-Key: order-1042"';
  const x = useSpring(neverAt, POP);
  return (
    <AbsoluteFill style={{ background: C.paperDeep }}>
      <Grid />
      <Rise delay={6} style={{ position: "absolute", left: LEFT, top: 170 }}>
        <Kicker n="03" label="Honest delivery" />
      </Rise>
      <Rise delay={10} style={{ position: "absolute", left: LEFT, top: 220, width: 760 }}>
        <Display size={100}>The response is the truth.</Display>
      </Rise>
      <Rise delay={at("s5", 3.7)} style={{ position: "absolute", left: LEFT, top: 460, width: 720 }}>
        <Sub>Delivery happens inside the request. No queue pretending your mail went out.</Sub>
      </Rise>
      <div style={{ position: "absolute", left: LEFT, top: 670, display: "flex", gap: 22 }}>
        {CODES.map((c, i) => (
          <Pop key={c.code} delay={answerAt + i * 9} from={0.8}>
            <div style={{ width: 236, padding: "22px 22px", borderRadius: 20, background: C.card, border: `1px solid ${C.lineSoft}`, boxShadow: "0 14px 30px -18px rgba(30,25,18,0.3)", fontFamily: F.sans }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontFamily: F.mono, fontSize: 34, fontWeight: 700, color: c.fg }}>{c.code}</span>
                <span style={{ fontSize: 17, fontWeight: 600, color: c.fg, background: c.bg, padding: "3px 10px", borderRadius: 99 }}>{c.label}</span>
              </div>
              <div style={{ fontSize: 19, lineHeight: 1.4, color: C.inkSoft, marginTop: 12 }}>{c.body}</div>
            </div>
          </Pop>
        ))}
      </div>

      <Pop delay={4} from={0.95} style={{ position: "absolute", left: 1000, top: 150, width: 800 }}>
        <Terminal title="your app" style={{ position: "relative", width: 800, minHeight: 470 }} size={21}>
          <span style={{ color: C.codePink }}>$ </span><Typed text={req} from={at("s5", 0.2)} to={at("s5", 1.4)} />{"\n"}
          <span style={{ opacity: ramp(frame, answerAt, answerAt + 6) }}><span style={{ color: "#7ee2a8" }}>→ 200</span>{' { "id": "msg_8fk2…" }'}</span>{"\n"}
          <span style={{ color: faint, opacity: ramp(frame, at("s5", 3.7), at("s5", 4.0)) }}># Cloudflare's own answer, inline</span>{"\n\n"}
          <span style={{ opacity: ramp(frame, retryAt - 6, retryAt) }}><span style={{ color: C.codePink }}>$ </span><Typed text={req} from={retryAt} to={retryAt + 32} /></span>{"\n"}
          <span style={{ opacity: ramp(frame, onceAt, onceAt + 6) }}><span style={{ color: "#7ee2a8" }}>→ 200</span>{' { "id": "msg_8fk2…" }'}</span>{"\n"}
          <span style={{ color: faint, opacity: ramp(frame, onceAt + 8, onceAt + 14) }}># same key, same message</span>
        </Terminal>
      </Pop>

      {/* Sent once: one envelope delivered, the second crossed out. */}
      <div style={{ position: "absolute", left: 1000, top: 680, width: 800, display: "flex", alignItems: "center", gap: 28, opacity: ramp(frame, onceAt, onceAt + 10) }}>
        <Card style={{ flex: 1, padding: "26px 30px", display: "flex", alignItems: "center", gap: 26 }}>
          <div style={{ width: 84, height: 84, borderRadius: 22, background: C.okSoft, display: "grid", placeItems: "center" }}>
            <Icon name="mail" size={44} color={C.ok} />
          </div>
          <div style={{ position: "relative", width: 84, height: 84, borderRadius: 22, border: `2px dashed ${C.line}`, display: "grid", placeItems: "center" }}>
            <Icon name="mail" size={44} color={C.line} />
            <div style={{ position: "absolute", inset: -6, display: "grid", placeItems: "center", opacity: Math.min(1, x * 1.4), transform: `scale(${0.4 + 0.6 * x})` }}>
              <Icon name="x" size={80} color={C.bad} stroke={3} />
            </div>
          </div>
          <div style={{ fontFamily: F.sans }}>
            <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-0.02em", color: C.ink }}>Sent once.</div>
            <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-0.02em", color: C.bad, opacity: ramp(frame, neverAt, neverAt + 6) }}>Never twice.</div>
          </div>
        </Card>
      </div>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 6 · Replies come back. Threaded.
 * ==================================================================== */

const NAV: [string | null, [string, string, number?][]][] = [
  [null, [["globe", "Domains"]]],
  ["Sending", [["gauge", "Overview"], ["send", "Emails"], ["template", "Templates"], ["shield", "Suppressions"]]],
  ["Inbox", [["inbox", "All mail", 1], ["mail", "support@acme.com"]]],
  ["Integrations", [["key", "API keys"], ["webhook", "Webhooks"], ["plug", "MCP server"]]],
];

const Sidebar: React.FC<{ active: string; unread?: number; live?: number }> = ({ active, unread = 0, live = 0 }) => (
  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 230, background: C.paperDeep, borderRight: "1px solid #ded5c6", padding: "20px 14px", fontFamily: F.sans }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 8px 18px" }}>
      <Mark size={30} />
      <span style={{ fontSize: 19, fontWeight: 700, letterSpacing: "-0.03em" }}>Postey</span>
    </div>
    {NAV.map(([label, items]) => (
      <div key={label ?? "top"} style={{ marginBottom: 12 }}>
        {label && <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: C.inkSoft, padding: "8px 10px 4px" }}>{label}</div>}
        {items.map(([icon, name, count]) => {
          const on = name === active;
          return (
            <div key={name} style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", borderRadius: 8, fontSize: 14.5, fontWeight: on ? 600 : 500, color: on ? C.ink : "#3b3833", background: on ? C.paperDeeper : "transparent", paddingLeft: name.includes("@") ? 32 : 10 }}>
              {on && <span style={{ position: "absolute", left: -14, top: 7, bottom: 7, width: 3, borderRadius: "0 3px 3px 0", background: C.accent }} />}
              {!name.includes("@") && <Icon name={icon} size={17} color={on ? C.ink : C.inkSoft} />}
              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
              {count && unread > 0 && (
                <span style={{ marginLeft: "auto", minWidth: 20, height: 20, borderRadius: 10, background: C.accent, color: "#fff", fontSize: 11.5, fontWeight: 700, display: "grid", placeItems: "center", transform: `scale(${0.6 + 0.4 * Math.min(1, unread)})` }}>1</span>
              )}
              {count && live > 0 && <span style={{ position: "absolute", right: -4, top: 4, width: 8, height: 8, borderRadius: 4, background: C.ok, opacity: live }} />}
            </div>
          );
        })}
      </div>
    ))}
  </div>
);

export const InboxScene: React.FC = () => {
  const frame = useCurrentFrame();
  const replyAt = at("s6", 0.2);
  const threadAt = at("s6", 2.19);
  const attachAt = at("s6", 4.15);
  const liveAt = at("s6", 5.65);
  const reply = useSpring(replyAt, { damping: 17, stiffness: 120, mass: 0.9 });
  const thread = ramp(frame, threadAt, threadAt + 18, Easing.inOut(Easing.cubic));
  const toast = useSpring(liveAt, { damping: 16, stiffness: 150, mass: 0.8 });
  const pulse = frame >= liveAt ? 0.5 + 0.5 * Math.sin((frame - liveAt) / 4) : 0;
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Grid />
      <Glow color="rgba(255,77,109,0.10)" x={1300} y={500} r={700} />
      <Rise delay={6} style={{ position: "absolute", left: LEFT, top: 250 }}>
        <Kicker n="04" label="Inbox" />
      </Rise>
      <Rise delay={10} style={{ position: "absolute", left: LEFT, top: 300, width: 620 }}>
        <Display size={92}>Replies come back.</Display>
      </Rise>
      <Rise delay={threadAt - 4} style={{ position: "absolute", left: LEFT, top: 505, width: 620 }}>
        <Display size={92} style={{ color: C.accent }}>Threaded.</Display>
      </Rise>
      <Rise delay={attachAt} style={{ position: "absolute", left: LEFT, top: 650, width: 580 }}>
        <Sub>Attachments and all, live in the dashboard the moment they land.</Sub>
      </Rise>

      <Pop delay={2} from={0.96} style={{ position: "absolute", left: 760, top: 90, width: 1100, height: 900 }}>
        <Browser url="acme-api.acme.workers.dev/inbox" width={1100} height={900} style={{ left: 0, top: 0 }}>
          <div style={{ position: "absolute", left: 0, top: 0, width: 1100 / 1.18, height: 854 / 1.18, zoom: 1.18 }}>
          <Sidebar active="All mail" unread={reply} live={pulse} />
          <div style={{ position: "absolute", left: 230, right: 0, top: 0, bottom: 0, padding: "30px 38px", fontFamily: F.sans }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ fontSize: 23, fontWeight: 600, letterSpacing: "-0.02em" }}>Invoice INV-2026-0142 for September</div>
            </div>
            <div style={{ fontSize: 14, color: C.inkSoft, marginTop: 4 }}>{reply > 0.5 ? "2 messages" : "1 message"} · support@acme.com</div>

            {/* The send it answers. */}
            <div style={{ marginTop: 22, background: C.card, border: `1px solid ${C.lineSoft}`, borderRadius: 16, padding: "18px 22px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 15 }}>
                <span><b>billing@acme.com</b> <span style={{ color: C.inkSoft }}>→ jane@customer.io</span></span>
                <span style={{ display: "flex", gap: 10, alignItems: "center", color: C.inkSoft, fontSize: 13 }}><Badge status="delivered" /> 9:02 AM</span>
              </div>
              <div style={{ fontSize: 15, color: C.inkSoft, marginTop: 8 }}>Hi Jane, your invoice for September is attached. Thank you for your business.</div>
            </div>

            {/* The thread line: In-Reply-To, drawn. */}
            <div style={{ position: "relative", height: 56, marginLeft: 34 }}>
              <div style={{ position: "absolute", left: 0, top: 0, width: 3, height: 56 * thread, background: C.accent, borderRadius: 2 }} />
              <div style={{ position: "absolute", left: 20, top: 14, display: "flex", alignItems: "center", gap: 8, fontFamily: F.mono, fontSize: 13.5, color: C.accentDeep, background: C.accentSoft, padding: "4px 12px", borderRadius: 99, opacity: thread, transform: `translateX(${(1 - thread) * -12}px)` }}>
                <Icon name="check" size={14} color={C.accentDeep} stroke={3} /> In-Reply-To · msg_8fk2…
              </div>
            </div>

            {/* The reply, arriving. */}
            <div style={{ opacity: Math.min(1, reply * 1.3), transform: `translateY(${(1 - reply) * 80}px)` }}>
              <div style={{ background: C.card, border: `1px solid ${C.lineSoft}`, borderLeft: `4px solid ${C.accent}`, borderRadius: 16, padding: "20px 24px", boxShadow: "0 20px 40px -24px rgba(30,25,18,0.35)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 15 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ width: 34, height: 34, borderRadius: 17, background: "#d6c9f0", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 14 }}>JC</span>
                    <span><b>Jane Cooper</b> <span style={{ color: C.inkSoft }}>→ support@acme.com</span></span>
                  </span>
                  <span style={{ display: "flex", gap: 10, alignItems: "center", color: C.inkSoft, fontSize: 13 }}><Badge status="received" /> just now</span>
                </div>
                <div style={{ fontSize: 16, fontWeight: 600, marginTop: 14 }}>Re: Invoice INV-2026-0142 for September</div>
                <div style={{ fontSize: 16, lineHeight: 1.6, color: C.ink, marginTop: 6 }}>
                  Payment went out this morning. Can you switch our billing address to the Berlin office?
                </div>
                <div style={{ fontSize: 15, color: C.inkSoft, marginTop: 10 }}>Thanks, Jane</div>
                <div style={{ display: "flex", gap: 12, marginTop: 18 }}>
                  <Pop delay={attachAt} from={0.6} origin="left center">
                    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 12, border: `1px solid ${C.lineSoft}`, background: C.paper, fontSize: 14.5 }}>
                      <div style={{ width: 34, height: 40, borderRadius: 6, background: C.badSoft, display: "grid", placeItems: "center", fontFamily: F.mono, fontSize: 10, fontWeight: 700, color: C.bad }}>PDF</div>
                      <span><b>invoice-signed.pdf</b><br /><span style={{ color: C.inkSoft, fontSize: 13 }}>84 KB</span></span>
                    </div>
                  </Pop>
                  <Pop delay={attachAt + 6} from={0.6} origin="left center">
                    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 12, border: `1px solid ${C.lineSoft}`, background: C.paper, fontSize: 14.5 }}>
                      <div style={{ width: 52, height: 40, borderRadius: 6, background: "linear-gradient(135deg, #9cb4e8, #c3a6dc 60%, #eda3b8)" }} />
                      <span><b>berlin-office.jpg</b><br /><span style={{ color: C.inkSoft, fontSize: 13 }}>212 KB</span></span>
                    </div>
                  </Pop>
                </div>
              </div>
            </div>
          </div>
            {/* The reply box, ready to answer as the address that received it. */}
            <div style={{ position: "absolute", left: 268, right: 38, bottom: 26, opacity: ramp(frame, attachAt + 10, attachAt + 22), background: C.card, border: `1px solid ${C.lineSoft}`, borderRadius: 16, padding: "14px 18px", fontFamily: F.sans, display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 14.5, color: C.inkSoft, flex: 1 }}>Reply as <b style={{ color: C.ink }}>support@acme.com</b>…</span>
              <Icon name="paperclip" size={17} color={C.inkSoft} />
              <span style={{ background: C.accent, color: "#fff", fontSize: 14, fontWeight: 600, padding: "8px 16px", borderRadius: 10 }}>Send</span>
            </div>
          </div>
          {/* Live: the InboxHub pushes new mail to every open tab. */}
          <div style={{ position: "absolute", right: 30, bottom: 104, opacity: Math.min(1, toast * 1.3), transform: `translateY(${(1 - toast) * 30}px)` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, background: C.inkDeep, color: C.cream, borderRadius: 14, padding: "14px 20px", fontFamily: F.sans, fontSize: 15.5, boxShadow: "0 20px 40px -20px rgba(0,0,0,0.5)" }}>
              <span style={{ width: 10, height: 10, borderRadius: 5, background: "#7ee2a8", boxShadow: `0 0 0 ${4 + pulse * 5}px rgba(126,226,168,${0.25 - pulse * 0.15})` }} />
              <span><b>Live</b> · new reply from Jane Cooper</span>
            </div>
          </div>
        </Browser>
      </Pop>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 6b · Unlimited domains, unlimited inboxes.
 * ==================================================================== */

const DOMAINS = ["acme.com", "acme.io", "mail.acme.dev", "getacme.app", "acme.co.uk", "shop.acme.com"];
const ADDRESSES = [
  "support@", "billing@", "hello@", "orders@", "team@", "jobs@", "press@", "security@", "sales@", "invoices@",
  "agent@", "returns@", "partners@", "help@", "careers@", "legal@", "founders@", "ops@", "status@", "design@",
];

const DomainRow: React.FC<{ name: string; i: number }> = ({ name, i }) => {
  const frame = useCurrentFrame();
  const t = at("s6b", 0.15) + i * 6;
  const p = useSpring(t, POP);
  const recv = ramp(frame, at("s6b", 3.5) + i * 3, at("s6b", 3.5) + i * 3 + 8);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 4px", borderBottom: `1px solid ${C.lineSoft}`, opacity: Math.min(1, p * 1.3), transform: `translateX(${(1 - p) * 30}px)` }}>
      <Icon name="globe" size={20} color={C.inkSoft} />
      <span style={{ fontSize: 21, fontWeight: 600, color: C.ink, flex: 1 }}>{name}</span>
      <span style={{ fontSize: 15, fontWeight: 600, padding: "4px 12px", borderRadius: 99, background: C.okSoft, color: C.ok }}>Sending</span>
      <span style={{ fontSize: 15, fontWeight: 600, padding: "4px 12px", borderRadius: 99, background: recv > 0.5 ? C.accentSoft : "rgba(17,17,17,0.05)", color: recv > 0.5 ? C.accentDeep : C.inkSoft }}>Receiving</span>
    </div>
  );
};

export const Domains: React.FC = () => {
  const frame = useCurrentFrame();
  const domAt = at("s6b", 1.97);
  const inbAt = at("s6b", 3.55);
  const centAt = at("s6b", 5.17);
  const shown = Math.round(interpolate(frame, [inbAt - 4, inbAt + 34], [0, ADDRESSES.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.quad) }));
  const domCount = Math.round(interpolate(frame, [at("s6b", 0.15), at("s6b", 0.15) + 30], [0, DOMAINS.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const stamp = useSpring(centAt, { damping: 11, stiffness: 190, mass: 0.7 });
  return (
    <AbsoluteFill style={{ background: C.paperDeep }}>
      <Grid />
      <Glow color="rgba(255,77,109,0.13)" x={1400} y={560} r={720} />
      <Rise delay={6} style={{ position: "absolute", left: LEFT, top: 200 }}>
        <Kicker n="05" label="Domains & inboxes" />
      </Rise>
      <Rise delay={10} style={{ position: "absolute", left: LEFT, top: 250, width: 820 }}>
        <Sub style={{ fontSize: 38, color: C.ink }}>Bring every domain you own.</Sub>
      </Rise>
      <Rise delay={domAt - 3} style={{ position: "absolute", left: LEFT, top: 330, width: 880 }}>
        <Display size={88}>Unlimited domains.</Display>
      </Rise>
      <Rise delay={inbAt - 3} style={{ position: "absolute", left: LEFT, top: 430, width: 880 }}>
        <Display size={88} style={{ color: C.accent }}>Unlimited inboxes.</Display>
      </Rise>
      <Rise delay={inbAt + 8} style={{ position: "absolute", left: LEFT, top: 580, width: 760 }}>
        <Sub>Any address on any domain, with support+tag@ landing in support@.</Sub>
      </Rise>
      <div style={{ position: "absolute", left: LEFT, top: 760, opacity: Math.min(1, stamp * 1.4), transform: `scale(${1.5 - 0.5 * stamp}) rotate(${-4 * stamp}deg)`, transformOrigin: "left center" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 16, border: `4px solid ${C.accent}`, color: C.accent, borderRadius: 16, padding: "12px 26px", fontFamily: F.mono, fontSize: 34, fontWeight: 700, letterSpacing: "0.04em" }}>
          $0 per domain · $0 per inbox
        </div>
      </div>

      {/* The Domains page: every row can send and receive. */}
      <Pop delay={2} from={0.95} style={{ position: "absolute", left: 1040, top: 90, width: 760 }}>
        <Card style={{ padding: "24px 30px", fontFamily: F.sans }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em" }}>Domains</span>
            <span style={{ fontFamily: F.mono, fontSize: 18, color: C.inkSoft }}>{domCount} active</span>
          </div>
          {DOMAINS.map((d, i) => <DomainRow key={d} name={d} i={i} />)}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 14, fontSize: 18, fontWeight: 600, color: C.accentDeep, opacity: ramp(frame, domAt, domAt + 8) }}>
            <span style={{ fontSize: 24, lineHeight: 1 }}>+</span> Add domain
          </div>
        </Card>
      </Pop>
      {/* Inbox addresses, arriving faster than you can read them. */}
      <Pop delay={inbAt - 8} from={0.95} style={{ position: "absolute", left: 1040, top: 620, width: 760 }}>
        <Card style={{ padding: "22px 26px", fontFamily: F.sans, height: 360, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 14 }}>
            <span style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>Inbox addresses</span>
            <span style={{ fontFamily: F.mono, fontSize: 18, color: C.inkSoft }}>{Math.round(interpolate(frame, [inbAt - 4, inbAt + 34, inbAt + 150], [0, ADDRESSES.length, 480], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.in(Easing.quad) })).toLocaleString("en-US")}</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 9 }}>
            {ADDRESSES.slice(0, shown).map((a, i) => (
              <span key={a} style={{ fontFamily: F.mono, fontSize: 17, padding: "7px 12px", borderRadius: 10, background: i % 3 === 0 ? C.accentSoft : C.paper, color: i % 3 === 0 ? C.accentDeep : C.ink, border: `1px solid ${C.lineSoft}` }}>
                {a}<span style={{ color: C.inkSoft }}>{DOMAINS[i % DOMAINS.length]}</span>
              </span>
            ))}
          </div>
        </Card>
      </Pop>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 7 · Your agents work the mailbox.
 * ==================================================================== */

const TOOLS = ["send_email", "get_email", "list_emails", "list_templates", "create_template", "list_replies", "get_reply", "get_reply_attachment", "get_conversation", "reply_to", "suppress_address", "list_suppressions"];
const LIT: Record<string, number> = { send_email: at("s7", 6.9), get_reply: at("s7", 7.72), reply_to: at("s7", 9.0) };

const ToolChip: React.FC<{ name: string; i: number }> = ({ name, i }) => {
  const frame = useCurrentFrame();
  const lit = LIT[name] ? ramp(frame, LIT[name], LIT[name] + 6) : 0;
  return (
    <Pop delay={at("s7", 5.1) + i * 2} from={0.7}>
      <div style={{ fontFamily: F.mono, fontSize: 19, padding: "9px 14px", borderRadius: 10, whiteSpace: "nowrap", color: lit > 0.5 ? "#fff" : "rgba(242,239,233,0.72)", background: lit > 0 ? `rgba(255,77,109,${0.25 + 0.75 * lit})` : "rgba(242,239,233,0.06)", border: `1px solid ${lit > 0 ? C.accent : "rgba(242,239,233,0.12)"}`, boxShadow: lit > 0 ? `0 0 ${24 * lit}px rgba(255,77,109,0.45)` : undefined }}>
        {name}
      </div>
    </Pop>
  );
};

/** One tool call in the agent's transcript. */
const Call: React.FC<{ t: number; tool: string; args: string; result: React.ReactNode }> = ({ t, tool, args, result }) => {
  const frame = useCurrentFrame();
  const p = ramp(frame, t, t + 6);
  const r = ramp(frame, t + 10, t + 16);
  return (
    <div style={{ opacity: p, transform: `translateY(${(1 - p) * 8}px)`, marginTop: 14, whiteSpace: "pre-wrap" }}>
      <div><span style={{ color: C.accent }}>⏺</span> <span style={{ color: "#fff", fontWeight: 700 }}>postey.{tool}</span><span style={{ color: "rgba(242,239,233,0.55)" }}> {args}</span></div>
      <div style={{ opacity: r, color: "rgba(242,239,233,0.8)", paddingLeft: 26 }}>↳ {result}</div>
    </div>
  );
};

export const Agents: React.FC = () => {
  const frame = useCurrentFrame();
  const keyAt = at("s7", 2.38);
  const loopAt = at("s7", 5.15);
  const green = "#7ee2a8";
  return (
    <AbsoluteFill style={{ background: C.inkDeep }}>
      <Grid color="rgba(242,239,233,0.06)" />
      <Glow color="rgba(255,77,109,0.22)" x={380} y={900} r={700} />
      <Glow color="rgba(255,77,109,0.12)" x={1500} y={200} r={600} />
      <Rise delay={6} style={{ position: "absolute", left: LEFT, top: 150 }}>
        <Kicker n="06" label="Agents" light />
      </Rise>
      <Rise delay={10} style={{ position: "absolute", left: LEFT, top: 200, width: 760 }}>
        <Display size={96} style={{ color: C.cream }}>Your agents work the mailbox.</Display>
      </Rise>
      <Rise delay={keyAt} style={{ position: "absolute", left: LEFT, top: 430, width: 700 }}>
        <Sub style={{ color: "rgba(242,239,233,0.62)" }}>A built-in MCP server. Twelve tools, one Bearer key, the same routes your code uses.</Sub>
      </Rise>
      <div style={{ position: "absolute", left: LEFT, top: 640, width: 740, display: "flex", flexWrap: "wrap", gap: 12 }}>
        {TOOLS.map((t, i) => <ToolChip key={t} name={t} i={i} />)}
      </div>

      <Pop delay={4} from={0.95} style={{ position: "absolute", left: 960, top: 235, width: 860 }}>
        <Terminal title="claude · ~/acme" style={{ position: "relative", width: 860, height: 610, background: "#262220" }} size={19.5}>
          <span style={{ color: C.codePink }}>$ </span>
          <Typed text={"claude mcp add --transport http postey \\\n    https://acme-send…/api/mcp \\\n    --header \"Authorization: Bearer pk_live_…\""} from={keyAt} to={keyAt + 40} />
          {"\n"}
          <span style={{ color: green, opacity: ramp(frame, keyAt + 50, keyAt + 56) }}>✓ Added postey · 12 tools</span>
          {"\n\n"}
          <span style={{ opacity: ramp(frame, loopAt - 4, loopAt) }}>
            <span style={{ color: "rgba(242,239,233,0.5)" }}>&gt; </span>
            <Typed text="Send Jane her invoice, then handle her reply." from={loopAt} to={loopAt + 22} />
          </span>
          <Call t={LIT.send_email} tool="send_email" args={'{ to: "jane@customer.io" }'} result={<><span style={{ color: green }}>200</span> · msg_8fk2… · delivered</>} />
          <Call t={LIT.get_reply} tool="get_reply" args={'{ id: "inb_3jd9…" }'} result={<>"Can you switch our billing address to Berlin?" · 📎 1</>} />
          <Call t={LIT.reply_to} tool="reply_to" args={'{ id: "inb_3jd9…", text: "Done, updated." }'} result={<>sent as <span style={{ color: C.codePink }}>support@acme.com</span> · threaded</>} />
        </Terminal>
      </Pop>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 8 · Everything the raw API leaves out.
 * ==================================================================== */

const Tile: React.FC<{ t: number; icon: string; title: string; children: React.ReactNode }> = ({ t, icon, title, children }) => (
  <Pop delay={t} from={0.86}>
    <div style={{ height: 300, background: C.card, border: `1px solid ${C.lineSoft}`, borderRadius: 26, padding: "26px 28px", boxShadow: "0 24px 50px -30px rgba(30,25,18,0.35)", fontFamily: F.sans, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div style={{ width: 46, height: 46, borderRadius: 13, background: C.accentSoft, display: "grid", placeItems: "center" }}>
          <Icon name={icon} size={24} color={C.accentDeep} />
        </div>
        <span style={{ fontSize: 30, fontWeight: 600, letterSpacing: "-0.02em", color: C.ink }}>{title}</span>
      </div>
      <div style={{ marginTop: 22 }}>{children}</div>
    </div>
  </Pop>
);

const LogRow: React.FC<{ to: string; subject: string; status: string }> = ({ to, subject, status }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 0", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 17 }}>
    <span style={{ fontWeight: 600, width: 170, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{to}</span>
    <span style={{ color: C.inkSoft, flex: 1, whiteSpace: "nowrap" }}>{subject}</span>
    <Badge status={status} size={13} />
  </div>
);

export const Layer: React.FC = () => {
  const frame = useCurrentFrame();
  const T8 = { log: at("s8", 2.8), tpl: at("s8", 4.1), sup: at("s8", 4.85), hook: at("s8", 5.95), bak: at("s8", 7.15), upd: at("s8", 8.4) };
  const press = T8.upd + 16;
  const upd = ramp(frame, press + 4, press + 40, Easing.inOut(Easing.quad));
  const v = (s: string) => <span style={{ color: C.accentDeep, background: C.accentSoft, borderRadius: 6, padding: "1px 6px" }}>{s}</span>;
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Grid />
      <Rise delay={6} style={{ position: "absolute", left: LEFT, top: 90 }}>
        <Kicker n="07" label="The product layer" />
      </Rise>
      <Rise delay={10} style={{ position: "absolute", left: LEFT, top: 138, width: 1640 }}>
        <Display size={86}>Everything the raw API leaves out.</Display>
      </Rise>
      <div style={{ position: "absolute", left: LEFT, top: 330, width: 1640, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 30 }}>
        <Tile t={T8.log} icon="list" title="Email log">
          <LogRow to="jane@customer.io" subject="Your receipt" status="delivered" />
          <LogRow to="sam@studio.dev" subject="Sign-in link" status="delivered" />
          <LogRow to="old@example.com" subject="Invoice" status="bounced" />
        </Tile>
        <Tile t={T8.tpl} icon="template" title="Templates">
          <div style={{ fontFamily: F.mono, fontSize: 19, lineHeight: 1.8, color: C.ink }}>
            Hi {v("{{name}}")},<br />order {v("{{order}}")} shipped.
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 14, fontSize: 15, color: C.inkSoft, alignItems: "center" }}>
            <Badge status="v3" size={13} /> test send <Icon name="check" size={16} color={C.ok} stroke={3} />
          </div>
        </Tile>
        <Tile t={T8.sup} icon="shield" title="Suppressions">
          {[["old@example.com", "hard bounce"], ["angry@spam.io", "complaint"]].map(([a, why]) => (
            <div key={a} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 17 }}>
              <span style={{ fontWeight: 600 }}>{a}</span>
              <Badge status={why} size={13} style={{ background: C.warnSoft, color: C.warn }} />
            </div>
          ))}
          <div style={{ fontSize: 16, color: C.inkSoft, marginTop: 14 }}>Added automatically. Blocked sends are never billed.</div>
        </Tile>
        <Tile t={T8.hook} icon="webhook" title="Signed webhooks">
          <div style={{ fontFamily: F.mono, fontSize: 15.5, lineHeight: 1.75, color: C.ink, background: C.paperDeep, borderRadius: 12, padding: "12px 16px" }}>
            <span style={{ color: C.inkSoft }}>Postey-Event:</span> email.delivered<br />
            <span style={{ color: C.inkSoft }}>Postey-Signature:</span> sha256=9f2c…<br />
            <span style={{ color: C.ok, fontWeight: 700 }}>← 200 OK</span> <span style={{ color: C.inkSoft }}>· retried if not</span>
          </div>
        </Tile>
        <Tile t={T8.bak} icon="archive" title="Nightly backups">
          {["2026-09-24", "2026-09-23", "2026-09-22"].map((d, i) => (
            <div key={d} style={{ display: "flex", alignItems: "center", gap: 12, padding: "7px 0", fontFamily: F.mono, fontSize: 17, color: i === 0 ? C.ink : C.inkSoft }}>
              <Icon name="archive" size={18} color={i === 0 ? C.accentDeep : C.inkSoft} /> backups/{d}/
              {i === 0 && <Badge status="02:00" size={12} style={{ marginLeft: "auto" }} />}
            </div>
          ))}
          <div style={{ fontSize: 16, color: C.inkSoft, marginTop: 8 }}>To your own R2 bucket, 14 days kept.</div>
        </Tile>
        <Tile t={T8.upd} icon="refresh" title="One-click updates">
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontFamily: F.mono, fontSize: 24, fontWeight: 700 }}>
            <span style={{ color: C.inkSoft }}>v0.0.52</span> <span style={{ color: C.inkSoft }}>→</span> <span style={{ color: C.accentDeep }}>v0.0.53</span>
          </div>
          <div style={{ marginTop: 18, height: 54, borderRadius: 14, position: "relative", overflow: "hidden", background: upd >= 1 ? C.okSoft : C.accent, transform: `scale(${frame >= press && frame < press + 5 ? 0.96 : 1})`, display: "grid", placeItems: "center", fontSize: 20, fontWeight: 600, color: upd >= 1 ? C.ok : "#fff" }}>
            {upd > 0 && upd < 1 && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${upd * 100}%`, background: C.accentDeep }} />}
            <span style={{ position: "relative", display: "flex", alignItems: "center", gap: 8 }}>
              {upd >= 1 ? <><Icon name="check" size={20} color={C.ok} stroke={3} /> Up to date</> : upd > 0 ? "Migrating, then deploying…" : "Update"}
            </span>
          </div>
        </Tile>
      </div>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 9 · You pay Cloudflare. That's it.
 * ==================================================================== */

export const Pricing: React.FC = () => {
  const frame = useCurrentFrame();
  const cfAt = at("s9", 1.1);
  const zeroAt = at("s9", 2.75);
  const stamp = useSpring(zeroAt + 10, { damping: 10, stiffness: 200, mass: 0.7 });
  const checks = [["No markup per email", at("s9", 3.95)], ["No seats, no tiers", at("s9", 5.0)], ["Unlimited domains & inboxes", at("s9", 5.5)]] as const;
  return (
    <AbsoluteFill style={{ background: C.paperDeep }}>
      <Grid />
      <Glow color="rgba(255,77,109,0.12)" x={1400} y={700} r={650} />
      <Rise delay={4} style={{ position: "absolute", left: LEFT, top: 280 }}>
        <Kicker n="08" label="Pricing" />
      </Rise>
      <Rise delay={8} style={{ position: "absolute", left: LEFT, top: 330, width: 880 }}>
        <Display size={88}>And the bill?</Display>
      </Rise>
      <Rise delay={cfAt} style={{ position: "absolute", left: LEFT, top: 430, width: 880 }}>
        <Display size={88} style={{ color: C.accent }}>You pay Cloudflare.</Display>
      </Rise>
      <div style={{ position: "absolute", left: LEFT, top: 600 }}>
        {checks.map(([t, d]) => (
          <Rise key={t} delay={d} style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 14 }}>
            <div style={{ width: 40, height: 40, borderRadius: 20, background: C.okSoft, display: "grid", placeItems: "center" }}>
              <Icon name="check" size={24} color={C.ok} stroke={3} />
            </div>
            <span style={{ fontFamily: F.sans, fontSize: 34, fontWeight: 500, color: C.ink }}>{t}</span>
          </Rise>
        ))}
      </div>

      <Pop delay={cfAt} from={0.9} style={{ position: "absolute", left: 1040, top: 150, width: 720 }}>
        <Card style={{ padding: "30px 36px", fontFamily: F.sans }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Icon name="cloud" size={32} color={C.cf} stroke={2.2} />
            <span style={{ fontSize: 26, fontWeight: 600 }}>Cloudflare</span>
            <span style={{ marginLeft: "auto" }}><Eyebrow style={{ fontSize: 15 }}>The only bill</Eyebrow></span>
          </div>
          {[["Workers Paid plan", "$5 / mo"], ["3,000 emails a month", "included"], ["Then, per 1,000 emails", "$0.35"]].map(([a, b]) => (
            <div key={a} style={{ display: "flex", justifyContent: "space-between", padding: "14px 0", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 24 }}>
              <span style={{ color: C.inkSoft }}>{a}</span>
              <span style={{ fontFamily: F.mono, fontWeight: 700 }}>{b}</span>
            </div>
          ))}
          <div style={{ fontSize: 19, color: C.inkSoft, marginTop: 14 }}>100,000 emails a month ≈ $39, all in.</div>
        </Card>
      </Pop>
      <Pop delay={zeroAt} from={0.9} style={{ position: "absolute", left: 1040, top: 610, width: 720 }}>
        <Card style={{ padding: "30px 36px", fontFamily: F.sans, position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Mark size={36} />
            <span style={{ fontSize: 26, fontWeight: 600 }}>Postey</span>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 14, marginTop: 10 }}>
            <span style={{ fontSize: 120, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink, lineHeight: 1 }}>$0</span>
            <span style={{ fontSize: 26, color: C.inkSoft }}>to Postey, ever</span>
          </div>
          <div style={{ position: "absolute", right: 40, top: 56, transform: `rotate(-10deg) scale(${1.6 - 0.6 * stamp})`, opacity: Math.min(1, stamp * 1.4), border: `4px solid ${C.accent}`, color: C.accent, borderRadius: 14, padding: "8px 18px", fontFamily: F.mono, fontSize: 30, fontWeight: 700, letterSpacing: "0.08em" }}>
            NO MARKUP
          </div>
        </Card>
      </Pop>
    </AbsoluteFill>
  );
};

/* ======================================================================
 * 10 · Own your email. All of it.
 * ==================================================================== */

export const EndCard: React.FC = () => {
  const frame = useCurrentFrame();
  const p = useSpring(4, { damping: 11, stiffness: 150, mass: 0.8 });
  const flap = ramp(frame, 12, 28, Easing.inOut(Easing.cubic));
  const lines = ramp(frame, 16, 32);
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Grid opacity={0.7} />
      <Glow color="rgba(255,77,109,0.16)" x={960} y={420} r={800} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 170, display: "flex", justifyContent: "center", alignItems: "center", gap: 34 }}>
        <Mark size={190} p={p} flap={flap} lines={lines} />
        <Rise delay={10} distance={20}>
          <div style={{ fontFamily: F.sans, fontWeight: 700, fontSize: 170, letterSpacing: "-0.055em", color: C.ink, lineHeight: 1 }}>Postey</div>
        </Rise>
      </div>
      <Rise delay={at("s10", 0.85)} style={{ position: "absolute", left: 0, right: 0, top: 440, textAlign: "center" }}>
        <Display size={84}>Own your email. <span style={{ color: C.accent }}>All of it.</span></Display>
      </Rise>
      <Rise delay={at("s10", 2.3)} style={{ position: "absolute", left: 0, right: 0, top: 600, display: "flex", justifyContent: "center", gap: 16 }}>
        {["Unlimited domains & inboxes", "Built on Cloudflare", "Send · Inbox · MCP"].map((t) => (
          <span key={t} style={{ fontFamily: F.sans, fontSize: 26, fontWeight: 500, color: C.inkSoft, padding: "10px 22px", borderRadius: 99, border: `1px solid ${C.line}`, background: "rgba(251,248,243,0.7)" }}>{t}</span>
        ))}
      </Rise>
      <Rise delay={at("s10", 2.75)} style={{ position: "absolute", left: 0, right: 0, top: 740, display: "flex", justifyContent: "center", alignItems: "center", gap: 30 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, background: C.accent, color: "#fff", padding: "22px 40px", borderRadius: 18, fontFamily: F.sans, fontSize: 36, fontWeight: 600, boxShadow: "0 24px 50px -20px rgba(255,77,109,0.6)" }}>
          <Icon name="cloud" size={36} color="#fff" stroke={2.2} /> Deploy to Cloudflare
        </div>
        <span style={{ fontFamily: F.mono, fontSize: 40, fontWeight: 500, color: C.ink }}>postey.app</span>
      </Rise>
    </AbsoluteFill>
  );
};
