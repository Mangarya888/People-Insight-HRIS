import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RealtimeLiveBadge } from '@/components/common/RealtimeLiveBadge';
import {
  useCompanyRealtimeSync,
  type UseCompanyRealtimeSyncOptions,
} from '@/hooks/useCompanyRealtimeSync';

type PostgresListener = (payload: Record<string, unknown>) => void;
type SubscribeCallback = (status: string) => void;

interface MockChannelRecord {
  name: string;
  handlers: Array<{
    event: string;
    config: { event: string; schema: string; table: string; filter: string };
    cb: PostgresListener;
  }>;
  subscribeCb: SubscribeCallback | null;
  on: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
}

const mockState: {
  channels: MockChannelRecord[];
  channelFn: ((name: string) => unknown) | undefined;
  removeChannelFn: ReturnType<typeof vi.fn>;
} = {
  channels: [],
  channelFn: undefined,
  removeChannelFn: vi.fn(),
};

vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return {
      channel: mockState.channelFn,
      removeChannel: mockState.removeChannelFn,
    };
  },
  requireSupabaseClient: () => ({
    channel: mockState.channelFn,
    removeChannel: mockState.removeChannelFn,
  }),
}));

function createChannelMock(name: string): MockChannelRecord {
  const rec: MockChannelRecord = {
    name,
    handlers: [],
    subscribeCb: null,
    on: vi.fn(),
    subscribe: vi.fn(),
  };
  rec.on.mockImplementation(
    (
      event: string,
      config: { event: string; schema: string; table: string; filter: string },
      cb: PostgresListener,
    ) => {
      rec.handlers.push({ event, config, cb });
      return rec;
    },
  );
  rec.subscribe.mockImplementation((cb: SubscribeCallback) => {
    rec.subscribeCb = cb;
    return rec;
  });
  mockState.channels.push(rec);
  return rec;
}

function Harness(props: UseCompanyRealtimeSyncOptions) {
  const status = useCompanyRealtimeSync(props);
  return (
    <div>
      <span data-testid="rt-status">{status}</span>
      <RealtimeLiveBadge status={status} />
    </div>
  );
}

describe('Post-RC Feature — Supabase Realtime Live Sync (useCompanyRealtimeSync)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockState.channels = [];
    mockState.removeChannelFn = vi.fn();
    mockState.channelFn = vi.fn((name: string) => createChannelMock(name));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('subscribes with strict company_id filter, transitions to live on SUBSCRIBED, and debounces burst events', () => {
    const onEvent = vi.fn();
    const companyHq = '00000000-0000-4000-8000-000000000010';
    const tables = ['attendances', 'attendance_correction_requests', 'leave_requests'] as const;

    render(
      <Harness
        companyId={companyHq}
        tables={tables}
        onEvent={onEvent}
        debounceMs={400}
        channelKey="dashboard"
      />,
    );

    expect(screen.getByTestId('rt-status')).toHaveTextContent('connecting');
    expect(screen.queryByTestId('realtime-live-badge')).not.toBeInTheDocument();
    expect(mockState.channels).toHaveLength(1);

    const ch = mockState.channels[0];
    expect(ch.handlers).toHaveLength(3);
    expect(ch.handlers.map((h) => h.config)).toEqual([
      {
        event: '*',
        schema: 'public',
        table: 'attendances',
        filter: `company_id=eq.${companyHq}`,
      },
      {
        event: '*',
        schema: 'public',
        table: 'attendance_correction_requests',
        filter: `company_id=eq.${companyHq}`,
      },
      {
        event: '*',
        schema: 'public',
        table: 'leave_requests',
        filter: `company_id=eq.${companyHq}`,
      },
    ]);

    act(() => {
      ch.subscribeCb?.('SUBSCRIBED');
    });

    expect(screen.getByTestId('rt-status')).toHaveTextContent('live');
    expect(screen.getByTestId('realtime-live-badge')).toHaveTextContent('Live');

    // Simulate rapid burst of 4 events across tables within 150ms
    act(() => {
      ch.handlers[0].cb({ eventType: 'INSERT' });
      vi.advanceTimersByTime(100);
      ch.handlers[1].cb({ eventType: 'UPDATE' });
      vi.advanceTimersByTime(100);
      ch.handlers[2].cb({ eventType: 'INSERT' });
      ch.handlers[0].cb({ eventType: 'UPDATE' });
    });

    expect(onEvent).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(399);
    });
    expect(onEvent).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it('calls removeChannel on company switch (PI-HQ -> PI-SG) and on unmount without firing stale timers', () => {
    const onEvent = vi.fn();
    const companyHq = '00000000-0000-4000-8000-000000000010';
    const companySg = '00000000-0000-4000-8000-000000000011';
    const tables = ['attendances'] as const;

    const { rerender, unmount } = render(
      <Harness companyId={companyHq} tables={tables} onEvent={onEvent} debounceMs={400} />,
    );

    const hqChannel = mockState.channels[0];
    act(() => {
      hqChannel.subscribeCb?.('SUBSCRIBED');
      hqChannel.handlers[0].cb({ eventType: 'INSERT' });
    });

    // Switch company before debounce settles -> old channel & pending timer must be cleared
    rerender(
      <Harness companyId={companySg} tables={tables} onEvent={onEvent} debounceMs={400} />,
    );

    expect(mockState.removeChannelFn).toHaveBeenCalledTimes(1);
    expect(mockState.removeChannelFn).toHaveBeenCalledWith(hqChannel);
    expect(mockState.channels).toHaveLength(2);

    const sgChannel = mockState.channels[1];
    expect(sgChannel.handlers[0].config.filter).toBe(`company_id=eq.${companySg}`);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onEvent).not.toHaveBeenCalled();

    // Unmount cleans up the PI-SG channel too
    unmount();
    expect(mockState.removeChannelFn).toHaveBeenCalledTimes(2);
    expect(mockState.removeChannelFn).toHaveBeenCalledWith(sgChannel);
  });

  it('supports recipient_profile_id owner filter for notifications', () => {
    const onEvent = vi.fn();
    const companyHq = '00000000-0000-4000-8000-000000000010';
    const userId = '11111111-1111-4111-8111-111111111111';

    render(
      <Harness
        companyId={companyHq}
        tables={['notifications']}
        onEvent={onEvent}
        filterColumn="recipient_profile_id"
        filterValue={userId}
        channelKey="notifications"
      />,
    );

    expect(mockState.channels).toHaveLength(1);
    expect(mockState.channels[0].handlers[0].config).toEqual({
      event: '*',
      schema: 'public',
      table: 'notifications',
      filter: `recipient_profile_id=eq.${userId}`,
    });
  });

  it('gracefully falls back to idle when supabase.channel is unavailable', () => {
    mockState.channelFn = undefined;
    const onEvent = vi.fn();

    render(
      <Harness
        companyId="00000000-0000-4000-8000-000000000010"
        tables={['attendances']}
        onEvent={onEvent}
      />,
    );

    expect(screen.getByTestId('rt-status')).toHaveTextContent('idle');
    expect(screen.queryByTestId('realtime-live-badge')).not.toBeInTheDocument();
    expect(mockState.channels).toHaveLength(0);
    expect(onEvent).not.toHaveBeenCalled();
  });
});
