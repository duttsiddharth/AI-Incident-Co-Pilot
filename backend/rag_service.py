"""Keyword (BM25) search over the incident runbooks.
Uses rank_bm25 instead of heavy ML libraries to stay within Render's 512MB RAM limit."""

import logging
import re
from pathlib import Path
from typing import List

logger = logging.getLogger(__name__)

# Words that appear in most tickets and say nothing about the fault
COMMON_WORDS = set("""
a about after again all also although an and any are as at back be because been but by can cannot could did do does each
every few for from get gets give had has have here his her how i if in into is it its just keep keeps last like make many may
me more most much my new no not nobody nothing now of off on once one only onto or other our out over own per please same
several she show shows showing shown since so some still such than that the their them then there these they this those though
through time times to today together too two under until up us use used using very was we were what when where which while who
whole will with within without would yesterday you your
incident ticket impact symptom user users staff people team customer customers caller callers affected business report reported reports started ongoing
issue issues problem problems error errors failure failures fail fails failed working work works
wrong stuck total system line lines
day days hour hours minute minutes morning afternoon night monday week weeks year second seconds
""".split())
ENDINGS = ("ations", "ation", "ings", "ing", "ers", "er", "ed", "es", "s", "e")
# Tools and terms that name the same thing as a runbook word
SAME_AS = {"hostname": "dns", "hostnames": "dns", "nslookup": "dns", "oom": "memory"}


def words(text: str) -> List[str]:
    """Lower-case words without the common ones. Endings are cut so "registering" and "registered" match."""
    found = []
    for word in re.findall(r"[a-z0-9]+", text.lower().replace("one-way", "oneway").replace("-", " ").replace("'", "")):
        if word in COMMON_WORDS or len(word) == 1:
            continue
        word = SAME_AS.get(word, word)
        for ending in ENDINGS:
            if word.endswith(ending) and len(word) - len(ending) >= 4:
                word = word[:-len(ending)]
                break
        found.append(word)
    return found


def read_topics(text: str) -> List[dict]:
    """Split a runbook at its headings, so each topic stays with its own steps."""
    topics = []
    for part in re.split(r"\n(?=#{1,3} )", text):
        heading, _, body = part.strip().partition("\n")
        if "**Symptoms**" in body:
            topics.append({"title": heading.lstrip("# ").strip(), "text": body.strip()})
    return topics


class RAGService:
    def __init__(self):
        self.documents: List[dict] = []
        self.corpus: List[List[str]] = []
        self.titles: List[set] = []
        self.descriptions: List[set] = []
        self.bm25 = None
        self.is_loaded = False
        self.runbooks_dir = Path(__file__).parent / "runbooks"
        self._load_documents()

    def _load_documents(self):
        try:
            from rank_bm25 import BM25Okapi

            for md_file in sorted(self.runbooks_dir.glob("*.md")):
                for topic in read_topics(md_file.read_text(encoding="utf-8")):
                    self.documents.append({"source": md_file.name, **topic})
                    symptoms, _, rest = topic["text"].partition("**Root Causes**")
                    causes, _, steps = rest.partition("**Resolution Steps**")
                    title, symptoms = words(topic["title"]), words(symptoms)
                    self.titles.append(set(title))
                    self.descriptions.append(set(title + symptoms))
                    # The title and symptoms describe the fault, so they count more than the steps
                    self.corpus.append(title * 3 + symptoms * 3 + words(causes) * 2 + words(steps))

            if self.corpus:
                self.bm25 = BM25Okapi(self.corpus)
                self.is_loaded = True
                logger.info(f"BM25 RAG loaded: {len(self.documents)} topics")
            else:
                logger.warning("No runbook content found")
        except Exception as e:
            logger.error(f"RAG load error: {e}")
            self.is_loaded = False

    def search(self, query: str, top_k: int = 3) -> List[dict]:
        """Return the matching topics, best first: source, title, text, score and the words they share.
        The list is empty when no runbook covers the ticket."""
        if not self.is_loaded:
            return []
        wanted = sorted(set(words(query)))
        scores = self.bm25.get_scores(wanted)
        order = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)[:top_k]
        found = []
        for i in order:
            shared = set(wanted) & set(self.corpus[i])
            # Two shared words, one of them describing the fault, or one that is in the title
            covers = shared & self.titles[i] or (len(shared) > 1 and shared & self.descriptions[i])
            if scores[i] > 0 and covers:
                found.append({**self.documents[i], "score": round(float(scores[i]), 2), "shared_words": sorted(shared)})
        return found

    def retrieve(self, query: str, top_k: int = 3) -> str:
        found = self.search(query, top_k)
        if not found:
            return "No relevant runbook entries found. Provide general IT troubleshooting advice."
        return "\n---\n".join(f"[{d['source']}] {d['title']}\n{d['text']}" for d in found)
