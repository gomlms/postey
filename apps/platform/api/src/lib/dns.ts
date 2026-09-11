/**
 * Credential-free Email Sending onboarding detection: Cloudflare's onboarding
 * creates public records on the cf-bounce subdomain (MX + SPF TXT, DKIM TXT),
 * so DNS-over-HTTPS answers "is this domain onboarded?" without the instance
 * holding any Cloudflare API access. Same signal the deploy wizard polls.
 */

/** DNS RR type numbers as they appear in dns-json answers. */
const RR = { TXT: 16, MX: 15, SOA: 6 } as const;

/** A DKIM record that carries an actual public key. A bare "v=DKIM1; p="
 *  is a null key: domains publish it on a wildcard (*._domainkey - example.com
 *  does) to say "we sign nothing", and it must not read as onboarding. */
const DKIM_KEY = (d: string): boolean => {
  const flat = d.replace(/"\s*"/g, '').replace(/"/g, '');
  return /v=dkim1/i.test(flat) && /(^|;)\s*p=[A-Za-z0-9+/]{64,}/.test(flat);
};

/** Cloudflare's mail servers, for both Email Routing and the cf-bounce MX. */
const CF_MX = (d: string): boolean => /(^|\.)mx\.cloudflare\.net\.?$/i.test(d.trim().split(/\s+/).pop() ?? '');

/**
 * True only when an answer of the REQUESTED type exists whose content matches
 * `expect`. Counting any answer is not enough: a wildcard or CNAME on the
 * queried name returns answers for domains that were never onboarded (or are
 * not even the user's), which used to let Verify & activate pass wrongly.
 */
async function hasRecord(
  name: string,
  type: 'TXT' | 'MX',
  expect?: (data: string) => boolean
): Promise<boolean> {
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,
      { headers: { accept: 'application/dns-json' } }
    );
    if (!res.ok) return false;
    const data = (await res.json()) as { Answer?: { type?: number; data?: string }[] };
    return (data.Answer ?? []).some(
      a => a.type === RR[type] && (!expect || expect(String(a.data ?? '')))
    );
  } catch {
    return false;
  }
}

export interface SendingDnsChecks {
  spf: boolean;
  dkim: boolean;
  mx: boolean;
}

/* Content-matched against the records Cloudflare's onboarding writes
 * (Email Service docs, "Domain configuration"): SPF includes
 * _spf.mx.cloudflare.net, DKIM is a v=DKIM1 key, MX points at
 * route*.mx.cloudflare.net. A wildcard record passes none of them. */
export async function sendingDnsChecks(domain: string): Promise<SendingDnsChecks> {
  const [spf, dkim, mx] = await Promise.all([
    hasRecord(`cf-bounce.${domain}`, 'TXT', d => d.toLowerCase().includes('include:_spf.mx.cloudflare.net')),
    hasRecord(`cf-bounce._domainkey.${domain}`, 'TXT', DKIM_KEY),
    hasRecord(`cf-bounce.${domain}`, 'MX', CF_MX),
  ]);
  return { spf, dkim, mx };
}

/** Onboarded = a real DKIM key exists on cf-bounce._domainkey. SPF is not
 *  enough on its own: a wildcard TXT at the apex ("v=spf1 ~all" on
 *  *.example.com, a common anti-spoofing setup - test.com has one) answers
 *  for cf-bounce too. A wildcard null DKIM key (example.com) is rejected by
 *  requiring the key itself. This still only proves that SOME Cloudflare
 *  account onboarded the domain; lib/sending-verify.ts proves it is this one. */
export async function sendingDnsReady(domain: string): Promise<boolean> {
  const { dkim } = await sendingDnsChecks(domain);
  return dkim;
}

export interface RoutingDnsChecks {
  mx: boolean;
  dkim: boolean;
}

/**
 * Email Routing onboarding detection, same credential-free trick as sending:
 * enabling routing puts route1/2/3.mx.cloudflare.net MX records on the domain
 * itself plus a cf2024-1 DKIM key. Content-matched, so wildcards can't fake
 * it. This only proves routing is ENABLED - whether the catch-all actually
 * points at our inbound worker is invisible in DNS and is verified by the
 * self-probe instead (see routes/inbox.ts).
 */
export async function routingDnsChecks(domain: string): Promise<RoutingDnsChecks> {
  const [mx, dkim] = await Promise.all([
    hasRecord(domain, 'MX', CF_MX),
    hasRecord(`cf2024-1._domainkey.${domain}`, 'TXT', DKIM_KEY),
  ]);
  return { mx, dkim };
}

export interface ZoneFacts {
  /** The zone apex that holds the name (acme.dev for mail.acme.dev). */
  zone: string;
  isSubdomain: boolean;
  /** The zone is served by Cloudflare DNS - Email Service requires it. */
  cloudflareDns: boolean;
  /** Email Routing is already on at the apex (its MX points at Cloudflare).
   *  Matters for subdomains: the catch-all is one per zone. */
  apexRouting: boolean;
}

/**
 * Which zone holds a name, and who serves it, from one SOA lookup: for a
 * zone apex the SOA is in the answer, for anything below it the resolver
 * returns the zone's SOA in the authority section. The SOA's primary
 * nameserver says whether the zone is on Cloudflare DNS. No token.
 */
export async function zoneFacts(name: string): Promise<ZoneFacts | null> {
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=SOA`,
      { headers: { accept: 'application/dns-json' } }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      Answer?: { name?: string; type?: number; data?: string }[];
      Authority?: { name?: string; type?: number; data?: string }[];
    };
    const soa = [...(data.Answer ?? []), ...(data.Authority ?? [])].find(r => r.type === RR.SOA);
    if (!soa?.name) return null;
    const zone = soa.name.replace(/\.$/, '').toLowerCase();
    // A name nobody registered answers NXDOMAIN with the TLD's SOA. A new
    // subdomain answers NXDOMAIN too, but with its real zone - keep that.
    if (!zone.includes('.')) return null;
    const primary = String(soa.data ?? '').split(/\s+/)[0]?.toLowerCase() ?? '';
    const apexRouting = await hasRecord(zone, 'MX', CF_MX);
    return {
      zone,
      isSubdomain: zone !== name.toLowerCase(),
      cloudflareDns: /\.ns\.cloudflare\.com\.?$/.test(primary),
      apexRouting,
    };
  } catch {
    return null;
  }
}
