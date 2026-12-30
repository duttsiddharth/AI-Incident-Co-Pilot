"""Similar past incidents: matching, imports, privacy, and keeping the sample out of the evidence."""
import json

import pytest

import past_incidents
import server
from test_access_and_limits import ALICE, BOB, app, replies, run  # noqa: F401
from test_evidence import GOOD

LIST = ("number,opened_at,short_description,close_notes\n"
        "INC1,2026-03-01,One-way audio on the SBC,Opened RTP ports\n"
        "INC2,2026-03-02,Printer jam,Cleared paper\n")
TICKET = "One-way audio through the SBC on external calls"


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.setattr(server, "imported", past_incidents.ImportedIncidents())


async def analyze(client, ticket=TICKET, headers=ALICE):
    return (await client.post("/api/analyze", json={"ticket": ticket}, headers=headers)).json()


def test_the_sample_is_shown_but_is_never_evidence(app, monkeypatch):
    replies(monkeypatch, json.dumps({**GOOD, "hypotheses": [{**GOOD["hypotheses"][0], "sources": ["P1"]}]}))
    made = run(analyze)
    assert made["similar_incidents"][0]["ref"] == "SAMPLE-02" and made["similar_incidents"][0]["origin"] == "SAMPLE"
    assert not [e for e in made["evidence"] if e["kind"] == "past_incident"]
    assert made["evidence_level"] == "UNSUPPORTED"


def test_an_import_is_used_and_stays_with_its_owner(app, monkeypatch):
    replies(monkeypatch, json.dumps({**GOOD, "hypotheses": [{**GOOD["hypotheses"][0], "sources": ["T1", "P1"]}]}))

    async def steps(client):
        assert (await client.post("/api/past-incidents", json={"csv": LIST}, headers=ALICE)).json() == {"imported": 2}
        made = await analyze(client)
        match = made["similar_incidents"][0]
        assert (match["ref"], match["origin"], match["fix"]) == ("INC1", "IMPORTED", "Opened RTP ports")
        assert "one-way" in match["shared_words"] and made["evidence_level"] == "SUPPORTED"
        assert (await analyze(client, headers=BOB))["similar_incidents"][0]["origin"] == "SAMPLE"
        assert (await client.get("/api/past-incidents", headers=BOB)).json()["imported"] == 0
        await client.delete("/api/past-incidents", headers=BOB)
        assert (await client.get("/api/past-incidents", headers=ALICE)).json()["imported"] == 2
        await client.delete("/api/past-incidents", headers=ALICE)
        assert (await client.get("/api/past-incidents", headers=ALICE)).json()["imported"] == 0
    run(steps)


def test_own_incidents_count_only_once_a_person_confirms_the_cause(app, monkeypatch):
    replies(monkeypatch, json.dumps({**GOOD, "summary": "One-way audio through the SBC"}))

    async def steps(client):
        first = await analyze(client)
        path = f"/api/incidents/{first['id']}"
        await client.patch(path, json={"status": "RESOLVED"}, headers=ALICE)
        assert (await analyze(client))["similar_incidents"][0]["origin"] == "SAMPLE"
        await client.patch(path, json={"hypothesis_id": "H1", "hypothesis_status": "CONFIRMED"}, headers=ALICE)
        match = (await analyze(client))["similar_incidents"][0]
        assert (match["origin"], match["cause"], match["ref"]) == ("OWN", "RTP ports blocked", first["id"][:8])
    run(steps)


@pytest.mark.parametrize("text", ["", "hello", "a,b\n1,2", "summary,cause\n,\n", "summary,fix\n" + "x,y\n" * 301])
def test_an_unusable_file_is_refused_with_a_reason(app, text):
    async def steps(client):
        response = await client.post("/api/past-incidents", json={"csv": text}, headers=ALICE)
        assert response.status_code == 400 and len(response.json()["detail"]) > 10
        assert (await client.post("/api/past-incidents", json={"csv": LIST})).status_code == 400  # no session
    run(steps)


def test_imports_are_limited_and_expire(monkeypatch):
    store = past_incidents.ImportedIncidents()
    for n in range(past_incidents.MAX_OWNERS + 5):
        store.save(str(n), [{"ref": "1"}])
    assert len(store.lists) == past_incidents.MAX_OWNERS
    now = past_incidents.time.time()
    monkeypatch.setattr(past_incidents.time, "time", lambda: now + past_incidents.KEEP_SECONDS + 60)
    assert store.get("50") == [] and store.lists == {}


def test_an_unrelated_ticket_matches_nothing():
    assert past_incidents.similar("The colour printer prints blank pages", past_incidents.SAMPLE) == []
