import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Play, X } from 'lucide-react';
import { GITHUB_URL, SiteChrome } from '../site/chrome';
import { track } from '../site/track';

export const Route = createFileRoute('/')({
  component: Landing,
});

/* The landing page leads with the inbox: the hero is a live inbox, then
 * the journey of one email (send → reply → inbox → answer), then a chapter
 * each for Inbox, Teams, Agents and Sending, the rest of the product,
 * ownership + pricing, and the FAQ. Every chapter has a picture that
 * explains it without the text. Copy stays plain: say what it does. */

const SELF_HOST_URL = `${GITHUB_URL}/blob/main/docs/self-hosting.md`;

/* ------------------------------- building blocks ------------------------------ */

/** One band of the framed column: full-bleed background, hairline frame. */
function Band({
  id,
  tone = 'paper',
  children,
  className = '',
}: {
  id?: string;
  tone?: 'paper' | 'deep' | 'dark';
  children: ReactNode;
  className?: string;
}): ReactElement {
  const bg =
    tone === 'deep' ? 'bg-paper-deep' : tone === 'dark' ? 'bg-[#16130f] text-cream' : 'bg-paper';
  const frame = tone === 'dark' ? 'lg:border-cream/10' : 'lg:border-line';
  return (
    <section id={id} className={`scroll-mt-16 border-b border-line ${bg}`}>
      <div
        className={`mx-auto max-w-[1092px] px-5 py-20 sm:px-10 lg:border-x lg:px-14 lg:py-24 ${frame} ${className}`}
      >
        {children}
      </div>
    </section>
  );
}

function Kicker({ children, light = false }: { children: ReactNode; light?: boolean }): ReactElement {
  return (
    <p
      className={`font-mono text-xs font-semibold tracking-[0.08em] ${light ? 'text-[#ff8fa3]' : 'text-accent-deep'}`}
    >
      {children}
    </p>
  );
}

function H2({ children, className = '' }: { children: ReactNode; className?: string }): ReactElement {
  return (
    <h2
      className={`mt-3.5 text-balance text-4xl font-bold leading-[1.08] tracking-[-0.03em] sm:text-[44px] ${className}`}
    >
      {children}
    </h2>
  );
}

function Lead({ children, light = false }: { children: ReactNode; light?: boolean }): ReactElement {
  return (
    <p className={`mt-4.5 text-[17px] leading-relaxed ${light ? 'text-cream/70' : 'text-ink-soft'}`}>
      {children}
    </p>
  );
}

function Avatar({
  label,
  tone,
  size = 'h-7 w-7 text-[11px]',
  className = '',
}: {
  label: string;
  tone: string;
  size?: string;
  className?: string;
}): ReactElement {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold ${size} ${tone} ${className}`}
    >
      {label}
    </span>
  );
}

function Paperclip(): ReactElement {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="-mt-px inline">
      <path
        d="M8.5 3.5L4 8a1.4 1.4 0 0 0 2 2l4.6-4.6a2.6 2.6 0 0 0-3.7-3.7L2.3 6.3"
        fill="none"
        stroke="#64615c"
        strokeWidth="1.3"
      />
    </svg>
  );
}

/* ---------------------------------- data ---------------------------------- */

const JOURNEY: { icon: string; title: string; body: string; delay: string }[] = [
  { icon: '⌘', title: 'Your app sends', body: 'A receipt, through the Resend-compatible API', delay: '0s' },
  { icon: '↩', title: 'Customer replies', body: 'From Gmail, Outlook, anywhere', delay: '1.9s' },
  { icon: '▤', title: 'Lands in your inbox', body: 'Threaded to the receipt, live in the dashboard', delay: '3.6s' },
  { icon: '✦', title: 'Someone answers', body: 'A teammate, a webhook, or your AI agent', delay: '5.4s' },
];

const INBOX_POINTS: [string, string][] = [
  ['Threaded', 'Replies join the send they answer'],
  ['Live', 'New mail appears in every open tab'],
  ['Safe to open', 'Tracking images blocked, old quotes hidden'],
  ['Attachments', 'Stored in your own R2 bucket'],
  ['Compose', 'Write from any address you own'],
  ['support+tag@', 'Lands in support@ automatically'],
];

const AGENT_LINES: { text: string; tone?: string }[] = [
  { text: '→ list_replies(unread: true)', tone: 'text-cream/60' },
  { text: '  2 unread · Jane Cooper, Mia Chen' },
  { text: '→ get_conversation(inb_19ae…)', tone: 'text-cream/60' },
  { text: '  receipt #4821 → "switch to Berlin?"' },
  { text: '→ reply_to(inb_19ae…, "Done!…")', tone: 'text-cream/60' },
  { text: '  ✓ sent as support@acme.dev', tone: 'text-[#7fd1a0]' },
];

const EVERYTHING: [string, string][] = [
  ['Domain checklist', 'Checks DNS, a proof send and real mail arriving, step by step.'],
  ['Email log', "Every send, rendered, with each recipient's status."],
  ['Templates', 'Versioned, with variables and test sends.'],
  ['Suppressions', 'Bounces and complaints are never mailed again.'],
  ['Signed webhooks', 'Retried through a queue, with a delivery log.'],
  ['Scoped API keys', 'Hashed at rest, limited to one domain if you like.'],
  ['Nightly backups', 'Every table to your own R2, 14 days kept.'],
  ['One-click updates', 'With release notes, right in the dashboard.'],
];

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: 'How do replies reach Postey?',
    a: 'You turn on Email Routing for your domain in Cloudflare and send its mail to Postey. Postey shows you each step and checks that it worked.',
  },
  {
    q: 'Is it a full webmail?',
    a: "No. There are no folders, snooze or contacts. It's an inbox for replies to your product's emails.",
  },
  {
    q: 'What do I need?',
    a: 'A Cloudflare account on the Workers Paid plan, with your domain on Cloudflare DNS.',
  },
  {
    q: 'Does my mail leave my account?',
    a: 'No. postey.app only hosts the install wizard and the release notes.',
  },
  {
    q: 'Can my team use it?',
    a: 'Yes. Admins run everything. Members get their own mailbox and any shared inboxes you give them.',
  },
  {
    q: 'How many emails can I send a day?',
    a: 'Cloudflare sets a daily limit that grows as you send clean mail. If you reach it, the API answers 429 and tells you when to retry.',
  },
  {
    q: "What doesn't Postey do?",
    a: 'On purpose: no marketing campaigns, contact lists or scheduled sends. Not yet: sending many emails in one API call.',
  },
  {
    q: 'Can I install it without postey.app?',
    a: (
      <>
        Yes. The{' '}
        <a
          href={SELF_HOST_URL}
          onClick={() => track('self_host_click', { where: 'faq' })}
          className="text-ink underline underline-offset-2"
        >
          self-hosting guide
        </a>{' '}
        deploys the same Workers with wrangler.
      </>
    ),
  },
];

/* --------------------------------- sections -------------------------------- */

function HeroInbox(): ReactElement {
  return (
    <div className="grid min-h-[460px] overflow-hidden rounded-[18px] border border-line bg-white text-left shadow-[0_40px_90px_-40px_rgba(30,25,18,0.4)] md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:grid-cols-[210px_minmax(0,1fr)_minmax(0,1.5fr)]">
      <aside className="hidden flex-col gap-0.5 border-r border-paper-deeper bg-paper-deep px-3.5 py-5 text-[13.5px] lg:flex">
        <div className="px-2.5 pb-1.5 font-mono text-[10px] tracking-[0.08em] text-ink-soft">INBOX</div>
        <div className="flex items-center justify-between rounded-lg bg-paper-deeper px-2.5 py-2">
          All mail
          <span className="anim-badge rounded-full bg-accent px-[7px] font-mono text-[11px] text-white">3</span>
        </div>
        {[
          ['support@', 'bg-accent', ''],
          ['billing@', 'bg-[#1f8590]', ''],
          ['sam@', 'bg-[#a8801f]', '· you'],
        ].map(([name, dot, note]) => (
          <div key={name} className="flex items-center gap-2 px-2.5 py-2">
            <span className={`h-2 w-2 rounded-full ${dot}`} />
            {name}
            {note ? <span className="text-[11px] text-ink-soft">{note}</span> : null}
          </div>
        ))}
        <div className="px-2.5 pb-1.5 pt-4 font-mono text-[10px] tracking-[0.08em] text-ink-soft">
          ON THIS INBOX
        </div>
        <div className="flex px-2.5">
          <Avatar label="S" tone="bg-accent-soft border-2 border-paper-deep" />
          <Avatar label="K" tone="bg-[#e6f2f3] border-2 border-paper-deep" className="-ml-2" />
          <Avatar label="AI" tone="bg-[#16130f] text-white border-2 border-paper-deep" className="-ml-2 !text-[10px]" />
        </div>
      </aside>

      <div className="border-b border-line-soft text-[13px] md:border-b-0 md:border-r">
        <div className="flex items-center justify-between border-b border-line-soft px-4.5 py-3.5">
          <b className="text-sm">All mail</b>
          <span className="flex items-center gap-1.5 font-mono text-[10px] text-[#1f6b45]">
            <span className="anim-pulse h-1.5 w-1.5 rounded-full bg-[#1f8f5a]" />
            LIVE
          </span>
        </div>
        <div className="anim-mail-in border-b border-line-soft px-4.5 py-3">
          <div className="flex justify-between">
            <b>Jane Cooper</b>
            <span className="text-ink-soft">now</span>
          </div>
          <div>Re: Your receipt #4821</div>
          <div className="text-xs text-ink-soft">Can you switch our billing address to Berlin?</div>
          <span className="mt-1.5 inline-block rounded-md bg-paper-deep px-[7px] py-0.5 font-mono text-[10px]">
            ↩ reply to a receipt you sent
          </span>
        </div>
        {[
          ['Leo Park', '8:02', 'Re: Reset your password', 'Worked, thanks!'],
          ['Mia Chen', 'Tue', 'Question about the API', 'Is there a sandbox key I can…'],
          ['support@', 'Mon', 'Welcome to Acme', 'Sent · waiting for a reply'],
        ].map(([from, when, subject, snippet]) => (
          <div key={from} className="border-b border-line-soft px-4.5 py-3 last:border-b-0">
            <div className="flex justify-between">
              <b>{from}</b>
              <span className="text-ink-soft">{when}</span>
            </div>
            <div>{subject}</div>
            <div className="text-xs text-ink-soft">{snippet}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2.5 px-6 py-5.5 text-sm">
        <div className="text-lg font-semibold">Re: Your receipt #4821</div>
        <div className="flex justify-between rounded-[10px] border border-line-soft px-3.5 py-3 text-[13px] text-ink-soft">
          <span>You sent · Your receipt #4821 · $49.00</span>
          <span className="font-mono text-[11px]">08:12</span>
        </div>
        <div className="rounded-[10px] border border-line-soft p-3.5">
          <b className="text-[13px]">Jane Cooper</b>
          <p className="mt-1.5">
            Payment went out this morning. Can you switch our billing address to the Berlin office?
          </p>
          <span className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-line-soft px-2.5 py-1 font-mono text-[11px]">
            <Paperclip /> invoice-berlin.pdf
          </span>
        </div>
        <div className="rounded-[10px] border-[1.5px] border-accent bg-[#fffafb] p-3.5">
          <div className="flex justify-between gap-3 text-xs">
            <b>Reply as support@acme.dev</b>
            <span className="font-mono text-accent-deep">AI agent · via MCP</span>
          </div>
          <p className="anim-type mt-2">Done! Your next receipt will show the Berlin address. Thanks, Jane.</p>
        </div>
        <div className="anim-show-late flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-ink px-3.5 py-1.5 text-[13px] text-white">Sent ✓</span>
          <span className="text-xs text-ink-soft">Sam can see it in support@ · Jane gets it in her mail app</span>
        </div>
      </div>
    </div>
  );
}

function Hero({ onFilm }: { onFilm: () => void }): ReactElement {
  return (
    <section id="top" className="border-b border-line">
      <div className="mx-auto max-w-[1092px] px-5 pb-16 pt-20 text-center sm:px-10 lg:border-x lg:border-line lg:px-14 lg:pt-22">
        <p className="inline-flex items-center gap-2.5 rounded-full bg-accent-soft px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-accent-deep">
          <span className="anim-pulse h-[7px] w-[7px] rounded-full bg-accent" />
          Open source · runs in your Cloudflare
        </p>
        <h1 className="mx-auto mt-6.5 max-w-[900px] text-balance text-[44px] font-bold leading-[1.03] tracking-[-0.035em] sm:text-6xl lg:text-[68px]">
          Email for your team, your apps and your agents. On infrastructure you own.
        </h1>
        <p className="mx-auto mt-6 max-w-[720px] text-lg leading-relaxed text-ink-soft sm:text-xl">
          Postey gives your app a sending API and a shared inbox, inside your own Cloudflare account.
          Replies show up next to the email they answer, and your team or your AI agent can reply.
        </p>
        <div className="mt-8.5 flex flex-wrap items-center justify-center gap-3.5">
          <Link
            to="/deploy"
            onClick={() => track('cta_deploy_click', { where: 'hero' })}
            className="rounded-xl bg-ink px-6.5 py-4 text-[17px] font-semibold text-white transition hover:bg-black"
          >
            Deploy in 5 minutes →
          </Link>
          <a
            href="#journey"
            onClick={() => track('how_it_works_click')}
            className="rounded-xl border border-line bg-white px-6 py-4 text-[17px] transition hover:border-ink-soft"
          >
            How it works
          </a>
        </div>
        <div className="mt-6">
          <button
            type="button"
            onClick={onFilm}
            className="group inline-flex items-center gap-3 rounded-full border border-line bg-white py-2 pl-2 pr-5 text-[15px] font-semibold text-ink shadow-[0_10px_30px_-18px_rgba(30,25,18,0.45)] transition hover:-translate-y-0.5 hover:border-accent"
          >
            <span className="anim-pulse flex h-9 w-9 items-center justify-center rounded-full bg-accent text-white transition group-hover:scale-110">
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </span>
            Watch the film
            <span className="font-mono text-xs font-normal text-ink-soft">1:11</span>
          </button>
        </div>
      </div>
      <div className="mx-auto max-w-[1092px] px-5 pb-18 sm:px-10 lg:border-x lg:border-line lg:px-14">
        <HeroInbox />
      </div>
    </section>
  );
}

function Journey(): ReactElement {
  return (
    <Band id="journey" tone="deep">
      <div className="reveal">
        <p className="text-center font-mono text-xs font-semibold tracking-[0.08em] text-accent-deep">HOW IT WORKS</p>
        <h2 className="mx-auto mt-3 max-w-[720px] text-balance text-center text-4xl font-bold tracking-[-0.03em] sm:text-[40px]">
          From sent email to answered reply.
        </h2>
        <div
          className="relative mx-[12.5%] mt-14 hidden h-0.5 md:block"
          style={{ background: 'repeating-linear-gradient(90deg,#c9c0b4 0 8px,transparent 8px 14px)' }}
        >
          <span className="anim-travel absolute -top-[17px] z-10 -ml-[18px] flex h-9 w-9 items-center justify-center rounded-[10px] border-2 border-ink bg-accent">
            <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
              <path d="M1 1h16v12H1zM1 1l8 6 8-6" fill="none" stroke="#111" strokeWidth="2" />
            </svg>
          </span>
        </div>
        <ol className="mt-10 grid grid-cols-2 gap-4 text-center md:mt-8.5 md:grid-cols-4">
          {JOURNEY.map((s) => (
            <li
              key={s.title}
              className="anim-step rounded-[14px] border-[1.5px] border-line bg-white px-4 py-5"
              style={{ animationDelay: s.delay }}
            >
              <div className="text-[28px]" aria-hidden="true">
                {s.icon}
              </div>
              <b className="mt-1.5 block">{s.title}</b>
              <span className="text-[13px] text-ink-soft">{s.body}</span>
            </li>
          ))}
        </ol>
      </div>
    </Band>
  );
}

function InboxChapter(): ReactElement {
  return (
    <Band id="inbox" className="grid items-center gap-14 md:grid-cols-2">
      <div className="reveal">
        <Kicker>01 · INBOX</Kicker>
        <H2>Replies land in your inbox, next to the email they answer.</H2>
        <Lead>
          Create addresses like support@ or billing@. When a customer replies to an email you sent, the
          reply appears right under it.
        </Lead>
        <dl className="mt-6.5 grid grid-cols-2 gap-x-5 gap-y-3.5 text-[14.5px]">
          {INBOX_POINTS.map(([t, d]) => (
            <div key={t}>
              <dt className="font-bold">{t}</dt>
              <dd className="text-[13.5px] text-ink-soft">{d}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="reveal relative h-[440px]" aria-hidden="true">
        <div className="lift absolute left-0 top-0 w-[78%] rounded-[14px] border border-line bg-white p-4.5 text-[13px] shadow-[0_20px_50px_-30px_rgba(30,25,18,0.35)]">
          <div className="font-mono text-[10px] tracking-[0.06em] text-ink-soft">YOU SENT · 08:12</div>
          <div className="mt-2 rounded-[10px] bg-paper p-3">
            <b>Acme</b> · Your receipt #4821
            <div className="mt-2 h-2 w-[70%] rounded bg-paper-deeper" />
            <div className="mt-1.5 h-2 w-1/2 rounded bg-paper-deeper" />
          </div>
        </div>
        <div className="absolute left-[20%] top-[118px] h-[60px] w-0.5 bg-accent" />
        <div className="lift anim-float absolute right-0 top-[170px] w-[80%] rounded-[14px] border-[1.5px] border-accent bg-white p-4.5 text-[13px] shadow-[0_30px_60px_-30px_rgba(255,77,109,0.45)]">
          <div className="flex justify-between">
            <b>Jane Cooper replied</b>
            <span className="font-mono text-[10px] text-accent-deep">NEW</span>
          </div>
          <p className="mt-2">Can you switch our billing address to the Berlin office?</p>
          <div className="mt-2.5 font-mono text-[11px] text-ink-soft">••• quoted history folded</div>
          <div className="mt-2.5 flex justify-between rounded-lg bg-paper px-3 py-2 text-xs text-ink-soft">
            2 remote images held back <span className="font-semibold text-ink">Show</span>
          </div>
        </div>
        <div className="lift absolute bottom-0 left-[6%] rounded-xl border border-line bg-[#16130f] px-4 py-3 font-mono text-xs text-cream">
          POST your-app.com/hooks · <span className="text-[#ff8fa3]">email.reply.received</span>
        </div>
      </div>
    </Band>
  );
}

function TeamChapter(): ReactElement {
  return (
    <Band id="team" tone="deep" className="grid items-center gap-14 md:grid-cols-2">
      <div
        className="reveal order-2 rounded-[18px] border border-line bg-white p-6.5 shadow-[0_30px_70px_-40px_rgba(30,25,18,0.35)] md:order-1"
        aria-hidden="true"
      >
        <div className="flex items-center justify-between">
          <b className="text-[17px]">support@acme.dev</b>
          <span className="rounded-full bg-[#e6f2ea] px-2.5 py-1 text-xs text-[#1f6b45]">Shared inbox</span>
        </div>
        <div className="mt-1.5 text-[13px] text-ink-soft">Who can open it</div>
        <div className="mt-4 flex flex-col gap-2.5 text-sm">
          {[
            ['S', 'bg-accent-soft', 'sam@acme.dev', '0s'],
            ['K', 'bg-[#e6f2f3]', 'kai@acme.dev', '.45s'],
            ['AI', 'bg-[#16130f] text-white !text-xs', "Kai's Claude · inbox key", '.9s'],
          ].map(([a, tone, who, delay]) => (
            <div
              key={who}
              className="anim-member flex items-center gap-3"
              style={{ animationDelay: delay }}
            >
              <Avatar label={a} tone={tone} size="h-[34px] w-[34px] text-sm" />
              <span className="flex-1">{who}</span>
              <span className="text-[#1f6b45]">✓</span>
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-col gap-2 border-t border-line-soft pt-4 text-[13px]">
          <div className="flex gap-2.5">
            <span className="w-[46px] shrink-0 font-mono text-[11px] text-ink-soft">09:44</span>
            <span>
              <b>kai@</b> replied to Jane Cooper
            </span>
          </div>
          <div className="flex gap-2.5">
            <span className="w-[46px] shrink-0 font-mono text-[11px] text-ink-soft">10:02</span>
            <span>
              <b>Kai's Claude</b> replied to Mia Chen
            </span>
          </div>
        </div>
      </div>
      <div className="reveal order-1 md:order-2">
        <Kicker>02 · SHARED INBOXES</Kicker>
        <H2>Shared inboxes for your team.</H2>
        <Lead>
          Share addresses like support@ with the people who should answer them, and every reply shows who
          sent it. Each person can also get a mailbox of their own, like sam@acme.dev, and sign in with it.
        </Lead>
        <ul className="mt-6 flex flex-col gap-2.5 text-[15px]">
          <li>✓ A member's own mailbox stays private, even from admins</li>
          <li>✓ Inbox keys let each member plug in their own AI client</li>
          <li>✓ Invite, pause or remove; no seat pricing</li>
        </ul>
      </div>
    </Band>
  );
}

/** Lines of the agent terminal appear one by one, hold, then start over.
 *  With reduced motion every line shows at once. */
function useTypedLines(count: number): number {
  const [shown, setShown] = useState(count);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let step = 0;
    setShown(0);
    const timer = window.setInterval(() => {
      step = (step + 1) % (count + 5);
      setShown(step);
    }, 750);
    return () => window.clearInterval(timer);
  }, [count]);
  return shown;
}

function AgentsChapter(): ReactElement {
  const shown = useTypedLines(AGENT_LINES.length + 1);
  const lines = [
    { text: '', tone: '' },
    ...AGENT_LINES,
  ];
  return (
    <Band id="agents" tone="dark" className="grid items-center gap-14 md:grid-cols-2">
      <div className="reveal">
        <Kicker light>03 · AGENTS</Kicker>
        <H2>AI agents can read and reply.</H2>
        <Lead light>
          Postey has a built-in MCP server. Connect Claude, Cursor or any MCP client with an API key, and it
          can read replies, open attachments and send answers.
        </Lead>
        <p className="mt-5.5 font-mono text-xs text-cream/50">
          12 tools · same limits and suppression checks as your code
        </p>
      </div>
      <div className="reveal overflow-hidden rounded-2xl border border-cream/15 bg-[#1d1a16]">
        <div className="border-b border-white/10 px-4 py-3 font-mono text-xs text-cream/50">
          claude · connected to postey
        </div>
        <div className="min-h-[260px] whitespace-pre-wrap p-5 font-mono text-[13px] leading-[1.9]">
          {lines.map((l, i) => (
            <div
              key={i}
              className={`transition-all duration-300 ${l.tone ?? ''} ${i < shown ? 'translate-x-0 opacity-100' : '-translate-x-1.5 opacity-0'}`}
            >
              {i === 0 ? (
                <>
                  <span className="text-[#ff8fa3]">you ›</span> Any customer replies I haven't answered?
                </>
              ) : (
                l.text
              )}
            </div>
          ))}
        </div>
      </div>
    </Band>
  );
}

function SendChapter(): ReactElement {
  return (
    <Band id="send" className="grid items-center gap-14 md:grid-cols-2">
      <div className="reveal order-2 overflow-hidden rounded-2xl bg-[#16130f] shadow-[0_24px_48px_-20px_rgba(30,25,18,0.35)] md:order-1">
        <div className="border-b border-white/10 px-4 py-3 font-mono text-xs text-cream/50">
          send.ts · already on Resend? change two lines
        </div>
        <pre className="overflow-x-auto whitespace-pre-wrap p-5 font-mono text-[13px] leading-[1.7] text-cream/90">
          <code>
            {'const resend = new Resend('}
            <span className="text-[#ff8fa3]">'pk_live_…'</span>
            {', {\n  '}
            <span className="text-[#ff8fa3]">baseUrl: 'https://acme-send.acme.workers.dev'</span>
            {`,
});

await resend.emails.send({
  from: 'Acme <support@acme.dev>',
  to: 'jane@customer.io',
  subject: 'Your receipt #4821',
  html: receipt,
});
`}
            <span className="text-[#7fd1a0]">// 200 · Cloudflare accepted it. Replies come back to support@.</span>
          </code>
        </pre>
      </div>
      <div className="reveal order-1 md:order-2">
        <Kicker>04 · SENDING</Kicker>
        <H2>Send email with a Resend-compatible API.</H2>
        <Lead>
          Use the same code and SDKs as Resend. Each request tells you right away whether the email was sent.
        </Lead>
        <div className="mt-6 flex flex-col gap-2.5 text-[14.5px]">
          {[
            ['200', 'text-[#1f7a4d]', 'Accepted, and the id is real.'],
            ['429', 'text-[#946d0f]', 'Daily limit reached. Retry with the same key; it sends once.'],
            ['422', 'text-[#d12f4e]', 'Bounced or complained before. Blocked, never billed.'],
          ].map(([code, tone, text]) => (
            <div key={code} className="flex gap-3">
              <span className={`w-11 shrink-0 font-mono font-semibold ${tone}`}>{code}</span>
              {text}
            </div>
          ))}
        </div>
      </div>
    </Band>
  );
}

function EverythingChapter(): ReactElement {
  return (
    <Band id="layer" tone="deep">
      <div className="reveal">
        <Kicker>05 · EVERYTHING AROUND IT</Kicker>
        <H2 className="max-w-[760px]">Everything else you need.</H2>
        <div className="mt-10 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {EVERYTHING.map(([t, d]) => (
            <div key={t} className="lift rounded-[14px] border border-line bg-white p-5.5">
              <b>{t}</b>
              <p className="mt-1.5 text-[13.5px] text-ink-soft">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </Band>
  );
}

function OwnItChapter(): ReactElement {
  return (
    <Band id="pricing" className="grid gap-14 md:grid-cols-2">
      <div className="reveal" id="own">
        <Kicker>06 · OWN IT</Kicker>
        <H2>Open source. Runs in your Cloudflare account.</H2>
        <Lead>
          Postey is MIT licensed. Everything runs in your own Cloudflare account, and your mail never passes
          through us. Install it with our wizard in about five minutes, or{' '}
          <a
            href={SELF_HOST_URL}
            onClick={() => track('self_host_click', { where: 'own_it' })}
            className="text-ink underline underline-offset-2"
          >
            by hand with wrangler
          </a>
          .
        </Lead>
        <div className="mt-6.5 flex flex-wrap gap-3">
          <Link
            to="/deploy"
            onClick={() => track('cta_deploy_click', { where: 'own_it' })}
            className="rounded-xl bg-ink px-5 py-3.5 text-[15px] font-semibold text-white transition hover:bg-black"
          >
            Deploy to Cloudflare
          </Link>
          <a
            href={GITHUB_URL}
            onClick={() => track('github_click', { where: 'own_it' })}
            className="rounded-xl border border-line bg-white px-5 py-3.5 text-[15px] transition hover:border-ink-soft"
          >
            Read the code
          </a>
        </div>
      </div>
      <div className="reveal lift rounded-[18px] border border-line bg-white p-8">
        <p className="font-mono text-xs font-semibold tracking-[0.08em] text-ink-soft">PRICING</p>
        <div className="mt-2.5 flex flex-wrap items-baseline gap-2.5">
          <span className="text-[56px] font-bold leading-none tracking-[-0.03em]">$0</span>
          <span className="text-ink-soft">to Postey. You pay Cloudflare:</span>
        </div>
        <dl className="mt-3.5 text-[14.5px]">
          {[
            ['Workers Paid plan', '$5 / month'],
            ['Emails included', '3,000 / month'],
            ['After that', '$0.35 per 1,000'],
            ['Inboxes, members, seats', 'Unlimited'],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between border-t border-line-soft py-3">
              <dt>{k}</dt>
              <dd className="font-bold">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[13px] text-ink-soft">
          For scale: 100,000 emails a month is about $39 in Cloudflare usage.
        </p>
      </div>
    </Band>
  );
}

function FaqChapter(): ReactElement {
  return (
    <Band id="faq" tone="deep">
      <div className="reveal">
        <h2 className="text-4xl font-bold tracking-[-0.03em] sm:text-[40px]">Questions</h2>
        <dl className="mt-7 grid gap-x-12 md:grid-cols-2">
          {FAQ.map(({ q, a }) => (
            <div key={q} className="border-t border-line py-5">
              <dt className="font-bold">{q}</dt>
              <dd className="mt-1.5 text-[14.5px] leading-relaxed text-ink-soft">{a}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Band>
  );
}

/** The 90-second launch film, played in a modal. */
function FilmModal({ onClose }: { onClose: () => void }): ReactElement {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Postey film"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/80 p-4 backdrop-blur-sm sm:p-8"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[1100px] overflow-hidden rounded-2xl bg-black shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white transition-colors hover:bg-black/70"
        >
          <X className="h-4 w-4" />
        </button>
        <video
          src="/postey-film.mp4"
          poster="/postey-film-poster.jpg"
          controls
          autoPlay
          playsInline
          onEnded={() => track('film_completed')}
          className="aspect-video w-full"
        />
      </div>
    </div>
  );
}

/* ---------------------------------- page ---------------------------------- */

function Landing(): ReactElement {
  const [filmOpen, setFilmOpen] = useState(false);
  const openFilm = (): void => {
    setFilmOpen(true);
    track('film_play', { where: 'hero' });
  };
  return (
    <SiteChrome>
      {filmOpen && <FilmModal onClose={() => setFilmOpen(false)} />}
      <main>
        <Hero onFilm={openFilm} />
        <Journey />
        <InboxChapter />
        <TeamChapter />
        <AgentsChapter />
        <SendChapter />
        <EverythingChapter />
        <OwnItChapter />
        <FaqChapter />
      </main>
    </SiteChrome>
  );
}
