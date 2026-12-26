import { mapFriendlyError } from '@/lib/friendlyErrors';
import { supabase } from '@/lib/supabase';
import type { NotificationsResponse } from '@/types/domain';

export async function getMyNotifications(
  unreadOnly = false,
  limit = 30,
): Promise<NotificationsResponse> {
  if (!supabase) return { unread_count: 0, items: [] };
  const { data, error } = await supabase.rpc('get_my_notifications', {
    p_unread_only: unreadOnly,
    p_limit: limit,
  });
  if (error) throw new Error(mapFriendlyError(error));
  const parsed = data as NotificationsResponse | null;
  return {
    unread_count: parsed?.unread_count ?? 0,
    items: parsed?.items ?? [],
  };
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('mark_notification_read', {
    p_notification_id: notificationId,
  });
  if (error) throw new Error(mapFriendlyError(error));
}

export async function markAllNotificationsRead(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('mark_all_notifications_read');
  if (error) throw new Error(mapFriendlyError(error));
}
