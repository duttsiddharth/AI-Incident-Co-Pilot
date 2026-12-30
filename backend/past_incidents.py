"""Similar past incidents.

Three sources: the visitor's own incidents whose cause a person confirmed, a list the visitor imports, and a small
made-up sample. The sample is only for show. It is never given to the AI or counted as evidence.
Imported lists stay in memory for the session, never in the database, and go after a day without use."""

import csv
import io
import time
from pathlib import Path
from typing import Dict, List

from rank_bm25 import BM25Okapi

from rag_service import words

MAX_TEXT = 200000
MAX_ROWS = 300
MAX_OWNERS = 100
KEEP_SECONDS = 86400
COLUMNS = {
    "ref": ("id", "number", "ref", "incident"),
    "date": ("date", "opened", "opened_at", "created", "time"),
    "summary": ("summary", "short_description", "short description", "description", "title"),
    "cause": ("cause", "root_cause", "root cause"),
    "fix": ("fix", "resolution", "resolution_steps", "close_notes", "close notes"),
}
WEAK = set(words("agent call"))  # in most tickets here, so they don't show a likeness on their own
LENGTHS = {"ref": 60, "date": 40, "summary": 500, "cause": 500, "fix": 500}


def read_csv(text: str) -> List[dict]:
    """Read a CSV with a header row. Raises ValueError with a message for the visitor."""
    try:
        rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff").strip())))
    except csv.Error:
        raise ValueError("This file couldn't be read as CSV")
    header = [h.strip().lower() for h in rows[0]] if rows else []
    places = {f: next((header.index(n) for n in names if n in header), None) for f, names in COLUMNS.items()}
    if places["summary"] is None or (places["cause"] is None and places["fix"] is None):
        raise ValueError("The first row needs a summary column, and a cause or fix column")
    found = []
    for cells in rows[1:]:
        item = {f: cells[p].strip()[:LENGTHS[f]] if p is not None and p < len(cells) else "" for f, p in places.items()}
        if item["summary"] and (item["cause"] or item["fix"]):
            found.append(item)
    if not found:
        raise ValueError("No row has both a summary and a cause or fix")
    if len(found) > MAX_ROWS:
        raise ValueError(f"Please import {MAX_ROWS} incidents or fewer")
    return found


SAMPLE = [{**i, "origin": "SAMPLE"} for i in read_csv((Path(__file__).parent / "past_incidents.csv").read_text(encoding="utf-8"))]


class ImportedIncidents:
    def __init__(self):
        self.lists: Dict[str, dict] = {}

    def _tidy(self):
        now = time.time()
        for owner in [o for o, v in self.lists.items() if now - v["used"] > KEEP_SECONDS]:
            del self.lists[owner]

    def save(self, owner: str, items: List[dict]):
        self._tidy()
        self.lists.pop(owner, None)
        while len(self.lists) >= MAX_OWNERS:
            del self.lists[min(self.lists, key=lambda o: self.lists[o]["used"])]
        self.lists[owner] = {"used": time.time(), "items": [{**i, "origin": "IMPORTED"} for i in items]}

    def get(self, owner: str) -> List[dict]:
        self._tidy()
        saved = self.lists.get(owner)
        if not saved:
            return []
        saved["used"] = time.time()
        return saved["items"]

    def clear(self, owner: str):
        self.lists.pop(owner, None)


def from_incidents(incidents: List[dict]) -> List[dict]:
    """The visitor's own resolved incidents. An AI-suggested cause that nobody confirmed isn't used."""
    return [{"ref": i["id"][:8], "date": str(i.get("created_at", ""))[:10], "summary": i.get("summary", "")[:500],
             "cause": i["confirmed_cause"][:500], "fix": "", "origin": "OWN"}
            for i in incidents if i.get("status") == "RESOLVED" and i.get("confirmed_cause")]


def similar(ticket: str, items: List[dict], top: int = 3) -> List[dict]:
    """The closest past incidents that share at least two distinctive words with the ticket, with those words."""
    if not items:
        return []
    corpus = [words(i["summary"]) * 2 + words(i["cause"]) for i in items]
    wanted = sorted(set(words(ticket)))
    index = BM25Okapi([c or ["-"] for c in corpus])
    # BM25 can score a word below zero in a short list, so rank on shared words first
    scores = index.get_scores(wanted)
    original = {}
    for w in ticket.replace("/", " ").split():
        w = w.strip(".,:;()[]\"'%")
        for stem in words(w):
            original.setdefault(stem, w.lower())
    found = []
    for n, item in enumerate(items):
        shared = set(wanted) & set(corpus[n])
        if len(shared - WEAK) >= 2 and shared & set(words(item["summary"])):
            found.append((len(shared), float(scores[n]), {**item, "shared_words": sorted({original.get(s, s) for s in shared})}))
    found.sort(key=lambda f: (f[0], f[1]), reverse=True)
    return [item for _, _, item in found[:top]]


def as_evidence(matches: List[dict]) -> List[dict]:
    """Real matches only. A made-up incident can't support a cause."""
    real = [m for m in matches if m["origin"] != "SAMPLE"]
    return [{"id": f"P{n}", "kind": "past_incident", "source": f"Past incident {m['ref']}".strip(),
             "text": f"{m['date']} {m['summary'][:250]} Cause: {m['cause'][:250] or 'not recorded'}. Fix: {m['fix'][:250] or 'not recorded'}.".strip()}
            for n, m in enumerate(real, 1)]
