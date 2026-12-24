#!/usr/bin/env python3
"""Your own spend limits: the three dollar amounts in config/quarterdeck.env that the Settings page can change.

  call   QUARTERDECK_CALL_BUDGET    the most one model call may spend
  cycle  QUARTERDECK_CYCLE_BUDGET   the most one `qtdeck cycle` may spend
  day    QUARTERDECK_DAILY_BUDGET   where queued and scheduled work stops for the day

A value you set is written to YOUR copy of the file, in the data folder, as a plain line (NAME="12.5"). The shipped file is never touched, and the
shell sources yours after it, so yours wins. Resetting removes the line. Only a plain dollar amount is ever written: that is what keeps the file safe to source.
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from integrations import common                                       # noqa: E402

NAMES = {"call": "QUARTERDECK_CALL_BUDGET", "cycle": "QUARTERDECK_CYCLE_BUDGET", "day": "QUARTERDECK_DAILY_BUDGET"}
AMOUNT = re.compile(r"\d{1,6}(\.\d{1,2})?")


# What one call of a duty may cost until 5 of its own are on record. purser, panel, surveyor and inspector: rounded up from the dearest tenth of
# this project's own calls (December 2026). The rest have no measurement behind them. A duty that is not here: the per-call limit.
FIRST = {"purser": 1.5, "panel": 2.0, "surveyor": 3.0, "inspector": 2.5, "assayer": 3.0, "marshal": 3.0, "lookout": 3.0, "pilot": 3.0, "caulker": 3.0}


def estimate(rows, duty, cap):
    """What one call of `duty` may cost: the dearest of its last 20 with a known cost, never over the per-call limit `cap` (0: no such limit)."""
    own = [r["cost"] for r in rows if r.get("duty") == duty and r.get("cost_known") is not False and not r.get("reused")
           and isinstance(r.get("cost"), (int, float)) and r["cost"] > 0][-20:]
    v = max(own) if len(own) >= 5 else FIRST.get(duty, cap)
    return min(v, cap) if cap > 0 else v


def spend_rows(home):
    try:
        lines = (Path(home) / "state" / "spend.jsonl").read_text(errors="replace").splitlines()
    except OSError:
        return []
    out = []
    for line in lines:
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if isinstance(r, dict):
            out.append(r)
    return out


def amount(v):
    """The dollar amount as text ('12.5'), or None if it is not a plain amount above zero (below a million, cents allowed)."""
    s = str(v).strip() if isinstance(v, (int, float, str)) and not isinstance(v, bool) else ""
    return s if AMOUNT.fullmatch(s) and float(s) > 0 else None


def check(values):
    """values: {call, cycle, day} as they would be after the change (text or None). A sentence for the first problem, else ''."""
    for k, v in values.items():
        if v is not None and amount(v) is None:
            return f"The {k} limit is an amount in dollars, like 12.50: above zero, below one million, cents at most."
    c, y = values.get("call"), values.get("cycle")
    if c is not None and y is not None and float(c) > float(y):
        return "The per-call limit cannot be more than the per-cycle limit: a cycle would never start a stage."
    return ""


def write(home, updates):
    """updates: {call|cycle|day: text, or None to go back to the default}. Rewrites only those lines of <home>/config/quarterdeck.env."""
    p = Path(home) / "config" / "quarterdeck.env"
    try:
        text = p.read_text()
    except FileNotFoundError:
        text = "# Your own settings. These win over the shipped config/quarterdeck.env.\n"
    for k, v in updates.items():
        name = NAMES[k]
        text = re.sub(rf"^{name}=.*\n?", "", text, flags=re.M)
        if v is not None:
            text = text.rstrip("\n") + "\n" + f'{name}="{amount(v)}"\n'
    common.write_private(p, text)


if __name__ == "__main__":                       # limits.py estimate <data folder> <per-call limit, or empty> <duty...>: one amount per duty, one per line
    if sys.argv[1:2] != ["estimate"] or len(sys.argv) < 5:
        sys.exit("usage: limits.py estimate <data folder> <per-call limit> <duty>...")
    _rows = spend_rows(sys.argv[2])
    for _d in sys.argv[4:]:
        print(f"{estimate(_rows, _d, float(amount(sys.argv[3]) or 0)):.4f}")
