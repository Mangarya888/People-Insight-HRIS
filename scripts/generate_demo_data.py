"""PeopleInsight — Local Synthetic CSV Fixture Generator (Python 3 + Pandas).

Menghasilkan file CSV contoh sintetis untuk pengujian Pipeline A (Import Master)
dan dataset fixture KPI PRD tanpa menyentuh server online.
"""

from pathlib import Path
import pandas as pd


def main() -> None:
    out_dir = Path("scripts/sample_data")
    out_dir.mkdir(parents=True, exist_ok=True)

    # Fixture Pipeline A: berisi baris valid, missing, duplicate, dan departemen invalid
    import_rows = [
        {
            "employee_code": "PI-101",
            "full_name": "Rizky Ramadhan",
            "department_code": "ENG",
            "position": "QA Engineer",
            "hire_date": "2026-02-02",
            "employment_type": "permanent",
        },
        {
            "employee_code": "PI-102",
            "full_name": "Nadia Putri",
            "department_code": "OPS",
            "position": "Operations Specialist",
            "hire_date": "2026-03-02",
            "employment_type": "contract",
        },
        {
            "employee_code": "PI-103",
            "full_name": "",  # missing full_name
            "department_code": "ENG",
            "position": "Intern",
            "hire_date": "2026-04-01",
            "employment_type": "intern",
        },
        {
            "employee_code": "PI-104",
            "full_name": "Departemen Tidak Valid",
            "department_code": "XYZ",  # invalid department
            "position": "Staff",
            "hire_date": "2026-04-01",
            "employment_type": "permanent",
        },
        {
            "employee_code": "PI-105",
            "full_name": "Duplikat Satu",
            "department_code": "FIN",
            "position": "Staff",
            "hire_date": "2026-04-01",
            "employment_type": "permanent",
        },
        {
            "employee_code": "PI-105",
            "full_name": "Duplikat Dua",
            "department_code": "FIN",
            "position": "Staff",
            "hire_date": "2026-04-01",
            "employment_type": "permanent",
        },
    ]

    df_import = pd.DataFrame(import_rows)
    import_path = out_dir / "employees_import_fixture.csv"
    df_import.to_csv(import_path, index=False)

    # Fixture KPI PRD §10 (2 employee x 5 hari = 10 expected employee-days)
    kpi_rows = [
        {"employee_code": "E1", "work_date": "2026-11-02", "status": "present", "is_late": False, "is_incomplete": False},
        {"employee_code": "E1", "work_date": "2026-11-03", "status": "present", "is_late": True, "is_incomplete": False},
        {"employee_code": "E1", "work_date": "2026-11-04", "status": "present", "is_late": False, "is_incomplete": True},
        {"employee_code": "E1", "work_date": "2026-11-05", "status": "leave", "is_late": False, "is_incomplete": False},
        {"employee_code": "E1", "work_date": "2026-11-06", "status": "absent", "is_late": False, "is_incomplete": False},
        {"employee_code": "E2", "work_date": "2026-11-02", "status": "present", "is_late": False, "is_incomplete": False},
        {"employee_code": "E2", "work_date": "2026-11-03", "status": "present", "is_late": True, "is_incomplete": False},
        {"employee_code": "E2", "work_date": "2026-11-04", "status": "present", "is_late": False, "is_incomplete": False},
        {"employee_code": "E2", "work_date": "2026-11-05", "status": "present", "is_late": False, "is_incomplete": False},
        {"employee_code": "E2", "work_date": "2026-11-06", "status": "leave", "is_late": False, "is_incomplete": False},
    ]
    df_kpi = pd.DataFrame(kpi_rows)
    kpi_path = out_dir / "kpi_fixture.csv"
    df_kpi.to_csv(kpi_path, index=False)

    print(f"Generated: {import_path} ({len(df_import)} rows)")
    print(f"Generated: {kpi_path} ({len(df_kpi)} rows)")


if __name__ == "__main__":
    main()
