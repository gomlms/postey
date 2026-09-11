import { useQuery, useQueryClient } from '@tanstack/react-query';

/**
 * Instance config served by the api worker (/api/config). Runtime, not
 * build-time: the same prebuilt bundle works on any deployment because the
 * worker tells it what it is. `version` and `deployInstanceId` are stamped by
 * the postey.app wizard and absent on dev/hand-deployed builds - everything
 * that talks to postey.app (update, destroy, release checks) keys off them.
 */
export interface InstanceConfig {
  sendUrl: string | null;
  sendingDomain: string | null;
  version: string | null;
  deployInstanceId: string | null;
  /** Cloudflare account and instance name (wizard-deployed, v0.0.50+). */
  accountId?: string | null;
  instance?: string | null;
}

const HOME = 'https://postey.app';

/** postey.app/update with this instance's wizard session pre-filled. */
export const updateUrl = (config: InstanceConfig | undefined): string =>
  `${HOME}/update?instance=${encodeURIComponent(config?.deployInstanceId ?? '')}`;

/** postey.app/destroy with this instance's wizard session pre-filled. */
export const destroyUrl = (config: InstanceConfig | undefined): string =>
  `${HOME}/destroy?instance=${encodeURIComponent(config?.deployInstanceId ?? '')}`;

export const changelogUrl = `${HOME}/changelog`;

export function useInstanceConfig(): InstanceConfig | undefined {
  const { data } = useQuery({
    queryKey: ['instance-config'],
    queryFn: async (): Promise<InstanceConfig> => {
      const res = await fetch('/api/config');
      if (!res.ok) throw new Error(`config fetch failed: ${res.status}`);
      return (await res.json()) as InstanceConfig;
    },
    staleTime: Infinity,
    retry: 2,
  });
  return data;
}

async function fetchLatestVersion(bust: boolean): Promise<string | null> {
  const res = await fetch(`${HOME}/api/deploy/latest-version${bust ? `?bust=${Date.now()}` : ''}`);
  if (!res.ok) throw new Error(`latest-version fetch failed: ${res.status}`);
  const body = (await res.json()) as { data?: { version?: string } };
  return body.data?.version ?? null;
}

/**
 * Latest published release, from postey.app's public CORS-open endpoint.
 * Only queried on wizard-deployed instances; `null` when unknown.
 */
export function useLatestVersion(): string | null | undefined {
  const config = useInstanceConfig();
  const { data } = useQuery({
    queryKey: ['latest-version'],
    enabled: Boolean(config?.version && config.deployInstanceId),
    queryFn: () => fetchLatestVersion(false),
    staleTime: 30 * 60_000,
    retry: false,
  });
  return data;
}

/** Force-refresh past every cache layer (react-query, browser, postey.app's
 *  five-minute edge cache) and store the answer where the sidebar reads it. */
export function useCheckForUpdates(): () => Promise<string | null> {
  const queryClient = useQueryClient();
  return async () => {
    const version = await fetchLatestVersion(true);
    queryClient.setQueryData(['latest-version'], version);
    return version;
  };
}
