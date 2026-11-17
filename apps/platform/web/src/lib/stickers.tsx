import type { ReactElement } from 'react';

/**
 * Sidebar stickers: small hand-drawn icons with a warm ink outline and calm
 * pastel fills, sitting straight on the sidebar's linen. Coral stays out of
 * them on purpose - it is kept for the logo, unread dots and the update card.
 */
export type StickerName =
  | 'domains'
  | 'members'
  | 'overview'
  | 'emails'
  | 'templates'
  | 'suppressions'
  | 'inbox'
  | 'key'
  | 'webhooks'
  | 'mcp'
  | 'avatar';

const INK = '#2a2622';
const CREAM = '#fffaf2';
const SKY = '#d3e1ec';
const BUTTER = '#f5e6b8';
const SAGE = '#d5e3cf';
const LAVENDER = '#dedaf0';

const S = {
  stroke: INK,
  strokeWidth: 2.3,
  strokeLinejoin: 'round',
  strokeLinecap: 'round',
} as const;

const ART: Record<StickerName, ReactElement> = {
  domains: (
    <>
      <circle cx="24" cy="24" r="17" fill={SAGE} {...S} />
      <ellipse cx="24" cy="24" rx="7.5" ry="17" fill={CREAM} {...S} />
      <path d="M7 24h34" fill="none" {...S} />
    </>
  ),
  members: (
    <>
      <circle cx="33" cy="19" r="6" fill={CREAM} {...S} />
      <path d="M27 40c0-7 2-11 6-11 5.5 0 9 4.5 9 11H27Z" fill={SAGE} {...S} />
      <circle cx="18" cy="17" r="7.5" fill={BUTTER} {...S} />
      <path d="M5 40c0-8 5.5-13 13-13s13 5 13 13H5Z" fill={SKY} {...S} />
    </>
  ),
  overview: (
    <>
      <path d="M6 35a18 18 0 1 1 36 0Z" fill={BUTTER} {...S} />
      <path d="M24 35 33 21" fill="none" {...S} />
      <circle cx="24" cy="35" r="3.4" fill="#e9a877" {...S} />
      <path d="M12 35v-1M36 35v-1M24 21v-2" fill="none" {...S} />
    </>
  ),
  emails: (
    <>
      <path d="M42 7 5 21l14 6 6 14L42 7Z" fill="#f6d5d6" {...S} />
      <path d="M19 27 42 7 25 41l-6-14Z" fill="#e58f98" {...S} />
    </>
  ),
  templates: (
    <>
      <rect x="7" y="8" width="34" height="12" rx="3.5" fill={LAVENDER} {...S} />
      <rect x="7" y="25" width="15" height="15" rx="3.5" fill={CREAM} {...S} />
      <rect x="27" y="25" width="14" height="15" rx="3.5" fill={BUTTER} {...S} />
    </>
  ),
  suppressions: (
    <>
      <path
        d="M24 6 39 12v11c0 9-6.5 15.5-15 19-8.5-3.5-15-10-15-19V12L24 6Z"
        fill="#f8dcc4"
        {...S}
      />
      <path d="M18 18 30 30M30 18 18 30" fill="none" {...S} />
    </>
  ),
  inbox: (
    <>
      <path d="M7 27 12 10h24l5 17v10a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V27Z" fill={SKY} {...S} />
      <path d="M7 27h10l2 5h10l2-5h10v10a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V27Z" fill={CREAM} {...S} />
      <path d="M18 17h12M16 22h16" fill="none" {...S} />
    </>
  ),
  key: (
    <>
      <circle cx="17" cy="24" r="8" fill={BUTTER} {...S} />
      <circle cx="17" cy="24" r="2.6" fill={INK} />
      <path d="M25 24h16M35 24v6M40 24v4" fill="none" {...S} />
    </>
  ),
  webhooks: (
    <>
      <rect x="6" y="6" width="36" height="36" rx="10" fill={LAVENDER} {...S} />
      <path d="M27 11 17 26h7l-3 11 11-16h-7l2-10Z" fill="#a59bd0" {...S} />
    </>
  ),
  mcp: (
    <>
      <path d="M24 6v6" fill="none" {...S} />
      <circle cx="24" cy="6" r="2.4" fill="#8fb38a" {...S} strokeWidth={1.8} />
      <rect x="8" y="12" width="32" height="27" rx="9" fill={SAGE} {...S} />
      <rect x="13" y="18" width="22" height="13" rx="6" fill={INK} />
      <circle cx="19" cy="24.5" r="2.2" fill={SAGE} />
      <circle cx="29" cy="24.5" r="2.2" fill={SAGE} />
      <path d="M5 23v6M43 23v6" fill="none" {...S} />
    </>
  ),
  avatar: (
    <>
      <circle cx="24" cy="24" r="21" fill={BUTTER} {...S} />
      <path
        d="M9.5 39.5c1.5-7.5 7.5-11.5 14.5-11.5s13 4 14.5 11.5A21 21 0 0 1 9.5 39.5Z"
        fill={SKY}
        {...S}
      />
      <circle cx="24" cy="19" r="7.5" fill={CREAM} {...S} />
    </>
  ),
};

export function Sticker({
  name,
  className,
}: {
  name: StickerName;
  className?: string;
}): ReactElement {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      {ART[name]}
    </svg>
  );
}
