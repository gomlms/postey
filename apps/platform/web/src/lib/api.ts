export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    credentials: 'same-origin',
  });
  const body = (await res.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!res.ok) throw new ApiError(res.status, body?.error ?? `Request failed (${res.status})`);
  return (body?.data ?? body) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

export const fmtTime = (ms: number | null | undefined): string =>
  ms ? new Date(ms).toLocaleString() : '-';

/** Compact, glanceable time for lists and threads: "09:54" today, "Wed"
 *  within the week, "2 Sep" this year, "2 Sep 2025" before that. Pair it
 *  with fmtTime in a title attribute so the exact moment is a hover away. */
export const fmtWhen = (ms: number | null | undefined): string => {
  if (!ms) return '-';
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days > 0 && days < 6) return d.toLocaleDateString(undefined, { weekday: 'short' });
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export const STATUS_COLORS: Record<string, string> = {
  active: 'bg-ok-soft text-ok',
  pending: 'bg-warn-soft text-warn',
  archived: 'bg-ink/8 text-ink-soft',
  delivered: 'bg-ok-soft text-ok',
  sent: 'bg-ok-soft text-ok',
  queued: 'bg-warn-soft text-warn',
  scheduled: 'bg-warn-soft text-warn',
  sending: 'bg-warn-soft text-warn',
  deferred: 'bg-warn-soft text-warn',
  partial: 'bg-warn-soft text-warn',
  bounced: 'bg-bad-soft text-bad',
  complained: 'bg-bad-soft text-bad',
  rejected: 'bg-bad-soft text-bad',
  failed: 'bg-bad-soft text-bad',
  suppressed: 'bg-ink/10 text-ink-soft',
  canceled: 'bg-ink/10 text-ink-soft',
};
