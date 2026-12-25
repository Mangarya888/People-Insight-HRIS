import * as React from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

export type RealtimeSyncStatus = 'connecting' | 'live' | 'idle';

export interface UseCompanyRealtimeSyncOptions {
  /** Active company UUID — changing this tears down and recreates the subscription cleanly. */
  companyId: string | null | undefined;
  /** Public schema table names registered in the `supabase_realtime` publication. */
  tables: readonly string[];
  /** Callback invoked after debounce when any matching postgres_changes event arrives. */
  onEvent: () => void;
  /** Toggle subscription without unmounting. Defaults to true. */
  enabled?: boolean;
  /** Debounce window in milliseconds to coalesce event bursts. Defaults to 400ms. */
  debounceMs?: number;
  /** Column used in the server-side Realtime filter. Defaults to `'company_id'`. */
  filterColumn?: string;
  /** Value used in the Realtime filter (`${filterColumn}=eq.${filterValue}`). Defaults to `companyId`. */
  filterValue?: string | null | undefined;
  /** Optional namespace prefix for channel naming diagnostics. */
  channelKey?: string;
}

let channelCounter = 0;

/**
 * Subscribes to Supabase Realtime `postgres_changes` strictly scoped to the active
 * company (or explicit owner column such as `recipient_profile_id` for notifications).
 *
 * - Debounces bursts (default 400ms) so multiple writes trigger one silent reload.
 * - Cleans up via `supabase.removeChannel(channel)` on unmount or company switch.
 * - Gracefully returns `'idle'` when `supabase` or `supabase.channel` is unavailable
 *   (e.g. in legacy mocked Vitest suites).
 */
export function useCompanyRealtimeSync({
  companyId,
  tables,
  onEvent,
  enabled = true,
  debounceMs = 400,
  filterColumn = 'company_id',
  filterValue,
  channelKey = 'sync',
}: UseCompanyRealtimeSyncOptions): RealtimeSyncStatus {
  const [status, setStatus] = React.useState<RealtimeSyncStatus>('idle');
  const onEventRef = React.useRef(onEvent);

  React.useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const resolvedFilterValue = filterValue !== undefined ? filterValue : companyId;
  const tablesKey = tables.join(',');

  React.useEffect(() => {
    const client = supabase;
    const targetTables = tablesKey ? tablesKey.split(',').filter(Boolean) : [];

    if (
      !enabled ||
      !resolvedFilterValue ||
      targetTables.length === 0 ||
      !client ||
      typeof client.channel !== 'function'
    ) {
      setStatus('idle');
      return;
    }

    let isActive = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    setStatus('connecting');

    const scheduleRefresh = () => {
      if (!isActive) return;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (isActive) {
          onEventRef.current();
        }
      }, debounceMs);
    };

    channelCounter += 1;
    const channelName = `pi-rt:${channelKey}:${companyId ?? 'scoped'}:${resolvedFilterValue}:${channelCounter}`;
    let channel: RealtimeChannel = client.channel(channelName);

    for (const table of targetTables) {
      channel = channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          filter: `${filterColumn}=eq.${resolvedFilterValue}`,
        },
        () => {
          scheduleRefresh();
        },
      );
    }

    channel.subscribe((subStatus) => {
      if (!isActive) return;
      if (subStatus === 'SUBSCRIBED') {
        setStatus('live');
      } else if (
        subStatus === 'CLOSED' ||
        subStatus === 'CHANNEL_ERROR' ||
        subStatus === 'TIMED_OUT'
      ) {
        setStatus('idle');
      }
    });

    return () => {
      isActive = false;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (typeof client.removeChannel === 'function') {
        void client.removeChannel(channel);
      }
      setStatus('idle');
    };
  }, [enabled, companyId, filterColumn, resolvedFilterValue, tablesKey, debounceMs, channelKey]);

  return status;
}
