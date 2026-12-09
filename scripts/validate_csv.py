"""PeopleInsight — Local CSV & KPI Fixture Validator (Python 3 + Pandas).

Memvalidasi struktur CSV import master serta merekonsiliasi expected KPI
berdasarkan fixture PRD §10 (presence 70%, late rate 28.57%, absent 10%).
"""

from pathlib import Path
import pandas as pd

VALID_DEPARTMENTS = {"ENG", "OPS", "FIN"}
VALID_TYPES = {"permanent", "contract", "intern"}


def validate_import_csv(csv_path: Path) -> dict[str, int]:
    df = pd.read_csv(csv_path, dtype=str).fillna("")
    codes = df["employee_code"].str.strip().str.upper()
    dup_codes = set(codes[codes.duplicated(keep=False)])

    valid = 0
    rejected = 0
    for _, row in df.iterrows():
        code = row["employee_code"].strip().upper()
        name = row["full_name"].strip()
        dept = row["department_code"].strip().upper()
        pos = row["position"].strip()
        hire = row["hire_date"].strip()
        emp_type = row["employment_type"].strip().lower()

        if (
            len(code) < 2
            or code in dup_codes
            or len(name) < 2
            or dept not in VALID_DEPARTMENTS
            or len(pos) < 2
            or emp_type not in VALID_TYPES
            or not hire
        ):
            rejected += 1
        else:
            valid += 1

    return {"total": len(df), "valid": valid, "rejected": rejected}


def reconcile_kpi_fixture(csv_path: Path) -> dict[str, float | int]:
    df = pd.read_csv(csv_path)
    expected = len(df)
    present = int((df["status"] == "present").sum())
    late = int(((df["status"] == "present") & (df["is_late"])).sum())
    leave = int((df["status"] == "leave").sum())
    absent = int((df["status"] == "absent").sum())
    incomplete = int(((df["status"] == "present") & (df["is_incomplete"])).sum())

    return {
        "expected_workdays": expected,
        "present_days": present,
        "presence_pct": round((present / expected) * 100, 2) if expected else 0.0,
        "late_pct": round((late / present) * 100, 2) if present else 0.0,
        "absent_pct": round((absent / expected) * 100, 2) if expected else 0.0,
        "leave_days": leave,
        "incomplete_days": incomplete,
    }


def main() -> None:
    base = Path("scripts/sample_data")
    import_csv = base / "employees_import_fixture.csv"
    kpi_csv = base / "kpi_fixture.csv"

    if import_csv.exists():
        print("Import fixture:", validate_import_csv(import_csv))
    if kpi_csv.exists():
        print("KPI reconciliation:", reconcile_kpi_fixture(kpi_csv))


if __name__ == "__main__":
    main()
