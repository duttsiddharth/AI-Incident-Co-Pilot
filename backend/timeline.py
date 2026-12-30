"""Timeline, alert groups and recent changes, worked out from pasted text without AI.

Pasted text can be CSV with a header row, or plain lines that start with a time.
Nothing here says that one event caused another. It only shows order and shared components."""

import csv
import io
import re
from datetime import datetime, timedelta, timezone
from typing import List, Optional

MAX_TEXT = 20000
MAX_ROWS = 200
GROUP_GAP = timedelta(minutes=15)
CHANGE_WINDOW = timedelta(hours=24)

COLUMNS = {
    "time": ("time", "timestamp", "date", "datetime", "start", "started", "opened", "implemented"),
    "component": ("component", "host", "service", "device", "ci", "node", "server", "system", "configuration item"),
    "severity": ("severity", "level", "priority"),
    "ref": ("id", "number", "ref", "change", "change id"),
    "text": ("message", "description", "summary", "text", "alert", "title", "short description"),
}
DATE_TIME = re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\s?(?:Z|[+-]\d{2}:?\d{2})?")
CLOCK = re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*([AaPp][Mm])?\b")
NAMED = re.compile(r"\b(?:host|device|service|component|ci|node|server|system)=([\w.\-]+)", re.I)
SEVERITY = re.compile(r"\b(CRITICAL|FATAL|ERROR|MAJOR|WARNING|WARN|MINOR|INFO)\b")


def read_time(text: str) -> Optional[datetime]:
    """Read a full date and time. A time without a zone stays without one."""
    match = DATE_TIME.search(text or "")
    if not match:
        return None
    value = re.sub(r"[.,]\d+", "", match.group()).replace("Z", "+00:00").replace(" +", "+").strip()
    try:
        found = datetime.fromisoformat(value)
        return found.astimezone(timezone.utc) if found.tzinfo else found
    except (ValueError, OverflowError):
        return None


def read_rows(text: str) -> List[dict]:
    """Return one item per row: time, component, severity, ref and text."""
    text = (text or "").strip()
    if not text:
        return []
    lines = text.splitlines()
    header = [h.strip().lower() for h in next(csv.reader([lines[0]]), [])]
    places = {field: next((header.index(n) for n in names if n in header), None) for field, names in COLUMNS.items()}
    if len(header) > 1 and places["text"] is not None:
        rows = []
        for cells in list(csv.reader(io.StringIO(text)))[1:MAX_ROWS + 1]:
            def cell(field):
                place = places[field]
                return cells[place].strip() if place is not None and place < len(cells) else ""
            if any(c.strip() for c in cells):
                rows.append({"time": read_time(cell("time")), "component": cell("component"),
                             "severity": cell("severity"), "ref": cell("ref"), "text": cell("text")})
        return rows
    rows = []
    for line in [x.strip() for x in lines if x.strip()][:MAX_ROWS]:
        when = read_time(line)
        rest = DATE_TIME.sub("", line, count=1).strip(" -|,") if when else line
        component, severity = NAMED.search(rest), SEVERITY.search(rest)
        rows.append({"time": when, "component": component.group(1) if component else "",
                     "severity": severity.group(1) if severity else "", "ref": "", "text": rest})
    return rows


def _order(when: datetime) -> datetime:
    return when.replace(tzinfo=None)


def _show(when: Optional[datetime]) -> Optional[str]:
    return when.isoformat() if when else None


def _shape(text: str) -> str:
    """The message with its numbers and IDs removed, so repeats of one alert look the same."""
    return re.sub(r"\S*\d\S*", "#", text.lower())


def group_alerts(alerts: List[dict]) -> List[dict]:
    """Group alerts on the same component when each is within 15 minutes of the one before.
    Alerts that name no component are grouped only with repeats of the same message."""
    groups, latest = [], {}
    timed = sorted((a for a in alerts if a["time"]), key=lambda a: _order(a["time"]))
    for alert in timed + [a for a in alerts if not a["time"]]:
        key = alert["component"].lower() or _shape(alert["text"])
        group = latest.get(key)
        near = group and (alert["time"] is None) == (group["last"] is None) and (
            alert["time"] is None or _order(alert["time"]) - _order(group["last"]) <= GROUP_GAP)
        if not near:
            group = {"component": alert["component"], "first": alert["time"], "last": alert["time"], "count": 0, "messages": []}
            groups.append(group)
            latest[key] = group
        group["last"] = alert["time"]
        group["count"] += 1
        if alert["text"] and alert["text"] not in group["messages"]:
            group["messages"].append(alert["text"])
    return groups


def ticket_start(ticket: str, alerts: List[dict]) -> Optional[datetime]:
    """When the trouble began: the earlier of the ticket's own date and time and the first alert."""
    times = [t for t in [read_time(ticket), *[a["time"] for a in alerts]] if t]
    return min(times, key=_order) if times else None


def mentioned(component: str, text: str) -> bool:
    return bool(component) and re.search(rf"(?<![\w-]){re.escape(component.lower())}(?![\w-])", text.lower()) is not None


def relate_changes(changes: List[dict], start: Optional[datetime], context: str) -> List[dict]:
    """Say when each change happened relative to the start, and whether its component is named in the incident."""
    related = []
    for change in changes:
        when = change["time"]
        if not when or not start:
            timing = "UNKNOWN"
        elif _order(when) > _order(start):
            timing = "AFTER"
        else:
            timing = "BEFORE" if _order(start) - _order(when) <= CHANGE_WINDOW else "EARLIER"
        related.append({**change, "timing": timing, "same_component": mentioned(change["component"], context),
                        "minutes_before": int((_order(start) - _order(when)).total_seconds() // 60) if timing in ("BEFORE", "EARLIER") else None})
    rank = {"BEFORE": 0, "UNKNOWN": 1, "EARLIER": 2, "AFTER": 3}
    return sorted(related, key=lambda c: (rank[c["timing"]], not c["same_component"], c["minutes_before"] or 0))


def build(ticket: str, alerts_text: str, changes_text: str) -> dict:
    """Return the timeline, alert groups and related changes for one incident."""
    alerts, changes = read_rows(alerts_text), read_rows(changes_text)
    start = ticket_start(ticket, alerts)
    context = ticket + "\n" + "\n".join(f"{a['component']} {a['text']}" for a in alerts)
    groups, related = group_alerts(alerts), relate_changes(changes, start, context)

    events, undated = [], []

    def add(when, kind, text, component=""):
        (events if when else undated).append({"time": when, "kind": kind, "component": component, "text": text})
    for line in ticket.splitlines():
        if read_time(line) or CLOCK.search(line):
            add(read_time(line), "ticket", line.strip().lstrip("-* "))
    for g in groups:
        add(g["first"], "alert", g["messages"][0] + (f" ({g['count']} alerts)" if g["count"] > 1 else "") if g["messages"] else "Alert", g["component"])
    for c in related:
        add(c["time"], "change", " ".join(x for x in (c["ref"], c["text"]) if x), c["component"])
    events.sort(key=lambda e: _order(e["time"]))
    zones = {e["time"].tzinfo is not None for e in events}

    return {
        "timeline": [{**e, "time": _show(e["time"])} for e in events + undated],
        "mixed_time_zones": len(zones) > 1,
        "alert_groups": [{**g, "first": _show(g["first"]), "last": _show(g["last"]), "messages": g["messages"][:5]} for g in groups],
        "changes": [{**c, "time": _show(c["time"])} for c in related],
        "started": _show(start),
    }


def as_evidence(built: dict) -> List[dict]:
    """Alert groups and the changes that could matter, in the form evidence.py uses."""
    items = []
    for n, g in enumerate(built["alert_groups"][:10], 1):
        when = f"{g['first']} to {g['last']}, " if g["first"] and g["first"] != g["last"] else f"{g['first']}, " if g["first"] else ""
        items.append({"id": f"A{n}", "kind": "alert", "source": f"Alerts: {g['component'] or 'no component named'}",
                      "text": f"{when}{g['count']} alert(s): " + "; ".join(m[:160] for m in g["messages"][:3])})
    could_matter = [c for c in built["changes"] if c["timing"] in ("BEFORE", "UNKNOWN")]
    for n, c in enumerate(could_matter[:6], 1):
        when = f"{c['time']}, {c['minutes_before']} minutes before the first sign of trouble" if c["timing"] == "BEFORE" else "time not known"
        items.append({"id": f"C{n}", "kind": "change", "source": f"Change {c['ref']}".strip(),
                      "text": f"{when}, on {c['component'] or 'an unnamed component'}: {c['text'][:200]}"})
    return items
