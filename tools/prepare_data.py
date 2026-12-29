"""Convert the original CSV into a local script so the app can open offline."""

import csv
import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "dist" if (ROOT / "dist").is_dir() else ROOT
COLUMNS = ["company_number", "name", "old_name", "state", "incorporated", "status", "paid_up_capital_inr"]


def convert():
    rows = []
    seen = set()
    with (ROOT / "companies.csv").open(encoding="utf-8-sig", newline="") as source:
        data = csv.DictReader(source)
        if data.fieldnames != COLUMNS:
            raise ValueError(f"Expected these columns in order {COLUMNS}")
        for line, row in enumerate(data, 2):
            if None in row or None in row.values():
                raise ValueError(f"Unexpected column count at line {line}")
            company = {key: value.strip() for key, value in row.items()}
            cin = company["company_number"]
            if not re.fullmatch(r"[A-Z][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}", cin) or cin in seen:
                raise ValueError(f"Invalid or duplicate CIN at line {line}")
            if not all(company[key] for key in COLUMNS if key != "old_name"):
                raise ValueError(f"Missing field at line {line}")
            seen.add(cin)
            date.fromisoformat(company["incorporated"])
            capital = int(company["paid_up_capital_inr"])
            if capital < 0:
                raise ValueError(f"Negative capital at line {line}")
            company["paid_up_capital_inr"] = capital
            rows.append(company)
    if not rows:
        raise ValueError("No company records")
    script = (
        "// Generated from companies.csv by tools/prepare_data.py\n"
        "const companyRows = [\n"
        + ",\n".join("  " + json.dumps(row, ensure_ascii=True) for row in rows)
        + "\n];\nif (typeof module !== 'undefined') module.exports = companyRows;\n"
    )
    (WEB / "companies.js").write_text(script, encoding="utf-8", newline="\n")
    print(f"Prepared {len(rows)} companies with {sum(bool(c['old_name']) for c in rows)} former names.")


if __name__ == "__main__":
    convert()
