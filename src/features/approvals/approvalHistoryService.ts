import { mapFriendlyError } from '@/lib/friendlyErrors';
import { requireSupabaseClient } from '@/lib/supabase';
import type { MyApprovalHistoryRow } from '@/types/domain';

export async function getMyApprovalHistory(limit = 50): Promise<MyApprovalHistoryRow[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('get_my_approval_history', {
    p_limit: limit,
  });
  if (error) throw new Error(mapFriendlyError(error));
  return (data ?? []) as MyApprovalHistoryRow[];
}
