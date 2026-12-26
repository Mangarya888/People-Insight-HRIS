import { ShieldCheck } from 'lucide-react';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { PermissionDelegationRow } from '@/types/domain';

interface DelegatedGrantLike {
  permission_code: string;
}

interface ActiveDelegationContextCardProps {
  activeDelegations: PermissionDelegationRow[];
  activeDelegatedGrants: DelegatedGrantLike[];
  activeTimezone: string;
}

export function ActiveDelegationContextCard({
  activeDelegations,
  activeDelegatedGrants,
  activeTimezone,
}: ActiveDelegationContextCardProps) {
  if (activeDelegations.length === 0 && activeDelegatedGrants.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Konteks delegasi aktif"
      className="rounded-[10px] border border-border bg-secondary/50 p-4 space-y-2"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
        <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
        <span>Delegasi Persetujuan Aktif</span>
      </div>
      {activeDelegations.length > 0 ? (
        <ul className="space-y-1.5 text-xs text-muted-foreground">
          {activeDelegations.map((del) => (
            <li key={del.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">
                Atasan asal: {del.delegator_name ?? del.delegator_profile_id.slice(0, 8)}
              </span>
              <span>· Izin: {del.delegated_permissions.join(', ')}</span>
              <span>· Scope: {del.scope_type}</span>
              <span>
                · Berlaku s.d. {formatDateID(del.valid_until)}{' '}
                {formatTimeInTimezone(del.valid_until, activeTimezone)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          Anda bertindak sebagai penerima delegasi aktif untuk:{' '}
          <strong className="text-foreground">
            {Array.from(new Set(activeDelegatedGrants.map((g) => g.permission_code))).join(', ')}
          </strong>
          . Delegasi kedaluwarsa atau dicabut otomatis disembunyikan dan ditolak oleh server.
        </p>
      )}
    </section>
  );
}
