import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Select } from '@/components/ui/select';
import { EmployeesDirectoryTab } from '@/features/employees/components/EmployeesDirectoryTab';
import type { Department, Employee } from '@/types/domain';

const DEPT_ENG: Department = {
  id: 'dept-eng',
  code: 'ENG',
  name: 'Engineering',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const SAMPLE_EMP: Employee = {
  id: 'emp-1',
  company_id: 'co-1',
  profile_id: null,
  employee_code: 'PI-001',
  full_name: 'Andi Pratama',
  department_id: DEPT_ENG.id,
  manager_id: null,
  department: { id: DEPT_ENG.id, code: DEPT_ENG.code, name: DEPT_ENG.name },
  position: 'Software Engineer',
  hire_date: '2026-01-02',
  end_date: null,
  employment_type: 'permanent',
  status: 'active',
  phone: null,
  address: null,
  birth_date: null,
  emergency_contact: null,
  nik_demo: null,
  created_at: '2026-01-02T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
};

describe('UI/UX Polish Pass (UI-01 .. UI-07)', () => {
  it('[UI-01] renders reusable Select with forwardRef, mobile 44px touch target, and global non-sidebar select rule', () => {
    const ref = React.createRef<HTMLSelectElement>();
    const onChange = vi.fn();

    render(
      <Select ref={ref} aria-label="Pilih opsi uji" defaultValue="a" onChange={onChange}>
        <option value="a">Opsi A</option>
        <option value="b">Opsi B</option>
      </Select>,
    );

    const selectEl = screen.getByLabelText('Pilih opsi uji') as HTMLSelectElement;
    expect(ref.current).toBe(selectEl);
    expect(selectEl.className).toContain('min-h-[44px]');
    expect(selectEl.className).toContain('md:min-h-[40px]');
    expect(selectEl.className).toContain('pr-9');
    expect(selectEl.className).toContain('border-input');

    fireEvent.change(selectEl, { target: { value: 'b' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(selectEl.value).toBe('b');

    const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    expect(css).toContain('select:not(.sidebar-select)');
    expect(css).toContain('padding-right: 2.25rem;');
  });

  it('[UI-01b & UI-03] differentiates empty directory vs empty filter results and enforces 44px mobile filter selects', () => {
    const { rerender } = render(
      <EmployeesDirectoryTab
        employees={[]}
        departments={[DEPT_ENG]}
        canCreateEmployee={true}
        pageMeta={{ totalCount: 0, page: 1, pageSize: 100, hasMore: false }}
        loadingMore={false}
        onLoadMore={vi.fn()}
        onOpenCreate={vi.fn()}
        onSelectDetail={vi.fn()}
        onOpenEdit={vi.fn()}
      />,
    );

    // 1. Zero employees in directory
    expect(screen.getByText('Belum ada data karyawan.')).toBeInTheDocument();
    expect(
      screen.getByText(/Mulai dengan menambahkan data karyawan pertama/i),
    ).toBeInTheDocument();

    const deptSelect = screen.getByLabelText('Filter departemen');
    const statusSelect = screen.getByLabelText('Filter status');
    expect(deptSelect.className).toContain('min-h-[44px]');
    expect(deptSelect.className).toContain('md:min-h-[40px]');
    expect(statusSelect.className).toContain('min-h-[44px]');
    expect(statusSelect.className).toContain('md:min-h-[40px]');

    // 2. Employees exist, but search filter matches 0 rows
    rerender(
      <EmployeesDirectoryTab
        employees={[SAMPLE_EMP]}
        departments={[DEPT_ENG]}
        canCreateEmployee={true}
        pageMeta={{ totalCount: 1, page: 1, pageSize: 100, hasMore: false }}
        loadingMore={false}
        onLoadMore={vi.fn()}
        onOpenCreate={vi.fn()}
        onSelectDetail={vi.fn()}
        onOpenEdit={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('Cari nama atau kode karyawan'), {
      target: { value: 'TIDAK-ADA-999' },
    });

    expect(screen.getByText('Tidak ada karyawan yang sesuai filter.')).toBeInTheDocument();
    expect(
      screen.getByText(/Coba sesuaikan kata kunci pencarian atau reset filter/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('Belum ada data karyawan.')).not.toBeInTheDocument();
  });
});
