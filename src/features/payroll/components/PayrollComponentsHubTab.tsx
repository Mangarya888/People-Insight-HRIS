import { CustomPayrollComponentsTab } from '@/features/payroll/components/CustomPayrollComponentsTab';
import { SalaryComponentsTab } from '@/features/payroll/components/SalaryComponentsTab';
import type {
  Department,
  Employee,
  EmployeeCustomPayrollComponent,
  EmployeeTaxProfile,
  PayrollComponentDefinition,
  PayrollPeriod,
  SalaryComponent,
} from '@/types/domain';

export type ComponentSubTab = 'base_tax' | 'custom';

interface PayrollComponentsHubTabProps {
  subTab: ComponentSubTab;
  onSubTabChange: (next: ComponentSubTab) => void;
  employees: Employee[];
  departments: Department[];
  components: SalaryComponent[];
  taxProfiles: EmployeeTaxProfile[];
  customDefinitions: PayrollComponentDefinition[];
  customAssignments: EmployeeCustomPayrollComponent[];
  periods?: PayrollPeriod[];
  activeCurrency: string;
  activeTimezone: string;
  onBaseSaved: () => Promise<void>;
  onCustomReload: () => Promise<void>;
  onError: (msg: string | null) => void;
  onToast: (msg: string | null) => void;
}

export function PayrollComponentsHubTab({
  subTab,
  onSubTabChange,
  employees,
  departments,
  components,
  taxProfiles,
  customDefinitions,
  customAssignments,
  periods = [],
  activeCurrency,
  activeTimezone,
  onBaseSaved,
  onCustomReload,
  onError,
  onToast,
}: PayrollComponentsHubTabProps) {
  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label="Sub-bagian komponen dan pajak"
        className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-secondary/45 p-1"
      >
        <button
          type="button"
          aria-pressed={subTab === 'base_tax'}
          onClick={() => onSubTabChange('base_tax')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            subTab === 'base_tax'
              ? 'bg-card text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Gaji Pokok &amp; Pajak ({components.length})
        </button>
        <button
          type="button"
          aria-pressed={subTab === 'custom'}
          onClick={() => onSubTabChange('custom')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            subTab === 'custom'
              ? 'bg-card text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Tunjangan &amp; Potongan Kustom ({customDefinitions.length})
        </button>
      </div>

      {subTab === 'base_tax' ? (
        <SalaryComponentsTab
          employees={employees}
          components={components}
          taxProfiles={taxProfiles}
          activeCurrency={activeCurrency}
          activeTimezone={activeTimezone}
          onSaved={onBaseSaved}
          onError={onError}
          onToast={onToast}
        />
      ) : (
        <CustomPayrollComponentsTab
          definitions={customDefinitions}
          assignments={customAssignments}
          periods={periods}
          employees={employees}
          departments={departments}
          activeCurrency={activeCurrency}
          activeTimezone={activeTimezone}
          onReload={onCustomReload}
          onError={onError}
          onToast={onToast}
        />
      )}
    </div>
  );
}
