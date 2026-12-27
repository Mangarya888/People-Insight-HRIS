import * as React from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '@/features/auth/useAuth';
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/features/notifications/notificationService';
import { useCompanyRealtimeSync } from '@/hooks/useCompanyRealtimeSync';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { NotificationItem } from '@/types/domain';

export function NotificationBell() {
  const { context, companies, activeCompanyId, companySwitchNonce } = useAuth();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const [open, setOpen] = React.useState(false);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [items, setItems] = React.useState<NotificationItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadNotifications = React.useCallback(
    async (silent = false) => {
      if (!context?.user_id) return;
      if (!silent && mountedRef.current) setLoading(true);
      try {
        const res = await getMyNotifications(false, 20);
        if (!mountedRef.current) return;
        setUnreadCount(res.unread_count);
        setItems(res.items);
      } catch {
        // Silently ignore if notifications table/RPC is not yet available in mocked tests
      } finally {
        if (!silent && mountedRef.current) setLoading(false);
      }
    },
    [context?.user_id],
  );

  React.useEffect(() => {
    void loadNotifications();
  }, [loadNotifications, activeCompanyId, companySwitchNonce]);

  const realtimeTables = React.useMemo(() => ['notifications'] as const, []);
  const handleRealtimeRefresh = React.useCallback(() => {
    void loadNotifications(true);
  }, [loadNotifications]);
  useCompanyRealtimeSync({
    companyId: activeCompanyId,
    tables: realtimeTables,
    onEvent: handleRealtimeRefresh,
    enabled: Boolean(context?.user_id && activeCompanyId),
    filterColumn: 'recipient_profile_id',
    filterValue: context?.user_id,
    channelKey: 'notifications',
  });

  React.useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) void loadNotifications();
  };

  const handleReadOne = async (id: string) => {
    try {
      await markNotificationRead(id);
      if (!mountedRef.current) return;
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, is_read: true } : it)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleReadAll = async () => {
    try {
      await markAllNotificationsRead();
      if (!mountedRef.current) return;
      setItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-label={`Notifikasi (${unreadCount} belum dibaca)`}
        aria-expanded={open}
        className="relative inline-flex min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-9 lg:w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-white tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Pusat Notifikasi"
          className="absolute right-0 mt-2 w-80 sm:w-96 rounded-[10px] border border-border bg-card shadow-lg z-40 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
            <span className="text-xs font-semibold text-foreground">
              Notifikasi ({unreadCount} belum dibaca)
            </span>
            {unreadCount > 0 ? (
              <button
                type="button"
                onClick={() => void handleReadAll()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Tandai semua dibaca
              </button>
            ) : null}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border">
            {loading && items.length === 0 ? (
              <p className="p-4 text-center text-xs text-muted-foreground">Memuat notifikasi…</p>
            ) : items.length === 0 ? (
              <p className="p-4 text-center text-xs text-muted-foreground">
                Belum ada notifikasi pada perusahaan aktif.
              </p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (!n.is_read) void handleReadOne(n.id);
                  }}
                  className={`w-full text-left px-3.5 py-2.5 transition-colors hover:bg-secondary/60 ${
                    n.is_read ? 'bg-card' : 'bg-secondary/35'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{n.title}</p>
                    {!n.is_read ? (
                      <span
                        className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary"
                        aria-label="Belum dibaca"
                      />
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground line-clamp-2">{n.body}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground tabular-nums">
                    {formatDateID(n.created_at)} · {formatTimeInTimezone(n.created_at, activeTimezone)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
