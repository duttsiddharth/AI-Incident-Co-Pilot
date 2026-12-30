"""Draft updates and the post-incident report. Drafts may not claim more than is on record."""
import json

import pytest

import reports
import server
from test_access_and_limits import ALICE, BOB, app, replies, run  # noqa: F401
from test_evidence import GOOD, analyze

P1 = {**GOOD, "priority": "P1", "bridge_update": "Bridge set up with the incident commander"}
OK = "People may have trouble hearing on calls. We are looking into it. Next update: [add time]"


def drafting(monkeypatch, reply):
    async def ask(messages, schema):
        if isinstance(reply, Exception):
            raise reply
        return json.dumps(reply)
    monkeypatch.setattr(server, "ask_model", ask)


def test_the_bridge_update_uses_only_the_ticket(app, monkeypatch):
    replies(monkeypatch, json.dumps(P1))
    update = run(analyze).json()["bridge_update"]
    assert "commander" not in update and "20+ users" in update and "Possible cause, not confirmed: RTP ports blocked." in update
    assert "[add time]" in update


@pytest.mark.parametrize("bad", [
    "One-way audio affects 350 users across the region. Next update: [add time]",
    "The root cause is a blocked port range on the firewall. Next update: [add time]",
    "The outage was caused by blocked ports. Next update: [add time]",
    "The service has been restored and calls are back to normal. Next update: [add time]",
    "Working.", "x" * 2000, None, ["a"]])
def test_a_draft_that_says_too_much_is_replaced(app, monkeypatch, bad):
    replies(monkeypatch, json.dumps(P1))
    drafting(monkeypatch, {"technical": bad, "leadership": OK, "users": OK})

    async def steps(client):
        made = (await analyze(client)).json()
        path = f"/api/incidents/{made['id']}"
        drafts = (await client.post(path + "/communications", headers=ALICE)).json()
        assert [drafts[a]["written_by"] for a in reports.AUDIENCES] == ["TEMPLATE", "AI", "AI"]
        assert "not confirmed" in drafts["technical"]["text"]
        assert (await client.get(path, headers=ALICE)).json()["communications"] == drafts
    run(steps)


@pytest.mark.parametrize("fine", [
    "The possible cause is blocked RTP ports, which is not confirmed. Next update: [add time]",
    "Audio on calls for 20+ users may be caused by blocked ports. Next update: [add time]"])
def test_careful_wording_is_kept(app, monkeypatch, fine):
    replies(monkeypatch, json.dumps(P1))
    drafting(monkeypatch, {"technical": fine, "leadership": OK, "users": OK})

    async def steps(client):
        made = (await analyze(client)).json()
        drafts = (await client.post(f"/api/incidents/{made['id']}/communications", headers=ALICE)).json()
        assert drafts["technical"] == {"text": fine, "written_by": "AI"}
    run(steps)


@pytest.mark.parametrize("ending", [
    "Next update: 11:00 AM EST.", "Next update: 11 a.m. EST", "\nThe next update will be at 11:30.", "Our next update is in 30 minutes.", ""])
def test_an_update_time_made_up_by_the_ai_is_left_for_a_person(ending):
    draft = reports.with_open_update_time(f"Calls may drop. We are looking into it. {ending}", {"status": "OPEN"})
    assert draft == "Calls may drop. We are looking into it. Next update: [add time]"
    assert reports.with_open_update_time(f"Calls work again. {ending}", {"status": "RESOLVED"}) == "Calls work again."


def test_a_time_elsewhere_in_a_draft_is_still_refused(app, monkeypatch):
    replies(monkeypatch, json.dumps(P1))
    bad = "We will share the next update at 11:45 today. Calls may drop until the ports are checked by the team."
    drafting(monkeypatch, {"technical": bad, "leadership": OK, "users": OK})

    async def steps(client):
        made = (await analyze(client)).json()
        drafts = (await client.post(f"/api/incidents/{made['id']}/communications", headers=ALICE)).json()
        assert drafts["technical"]["written_by"] == "TEMPLATE"
    run(steps)


def test_drafts_work_without_the_ai_and_stay_private(app, monkeypatch):
    replies(monkeypatch, json.dumps(P1))
    drafting(monkeypatch, RuntimeError("down"))

    async def steps(client):
        path = f"/api/incidents/{(await analyze(client)).json()['id']}"
        for reason in ("down", "limit"):
            drafts = await client.post(path + "/communications", headers=ALICE)
            assert drafts.status_code == 200 and {d["written_by"] for d in drafts.json().values()} == {"TEMPLATE"}, reason
            monkeypatch.setattr(server, "ANALYSES_PER_HOUR", 0)
        for headers in (BOB, {}):
            assert (await client.post(path + "/communications", headers=headers)).status_code == 404
            assert (await client.get(path + "/report", headers=headers)).status_code == 404
    run(steps)


def test_the_report_lists_what_is_missing_and_never_fills_it(app, monkeypatch):
    replies(monkeypatch, json.dumps(P1))

    async def steps(client):
        path = f"/api/incidents/{(await analyze(client)).json()['id']}"

        async def report():
            body = (await client.get(path + "/report", headers=ALICE)).json()
            return body, {s["heading"]: s["text"] for s in body["sections"]}
        body, text = await report()
        assert text["Confirmed cause"] == "Not recorded" and text["What fixed it"] == "Not recorded"
        assert "The cause, confirmed by a person" in body["gaps"] and "The effect on the business" in body["gaps"]
        for change in ({"hypothesis_id": "H1", "hypothesis_status": "CONFIRMED"}, {"status": "RESOLVED"},
                       {"fix_summary": "Reopened the ports", "follow_up_actions": "Add a port check, Sam, 5 June"}):
            assert (await client.patch(path, json=change, headers=ALICE)).status_code == 200
        body, text = await report()
        assert text["Confirmed cause"] == "RTP ports blocked" and text["What fixed it"] == "Reopened the ports"
        assert "minutes after it was opened" in text["Times"] and "status set to resolved" in text["Timeline"]
        assert body["gaps"] == ["When the trouble began", "The effect on the business"]
        parts = body["details"]
        assert (parts["confirmed_cause"], parts["fix"], parts["business"]) == ("RTP ports blocked", "Reopened the ports", "")
        assert parts["causes"][0]["status"] == "CONFIRMED" and "Ticket item 3" in parts["causes"][0]["sources"]
        assert parts["causes"][1]["sources"] == "none" and parts["timeline"][-1]["text"] == "Marked as resolved"
    run(steps)


def test_a_report_works_for_an_incident_saved_before_this_release():
    old = {"id": "1", "priority": "P2", "status": "OPEN", "summary": "Old", "created_at": "2026-01-01T10:00:00+00:00"}
    assert reports.post_incident(old)["sections"][0]["text"] == "Old"
    assert all(reports.templates(old).values())
