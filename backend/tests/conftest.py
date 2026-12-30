import pytest
import requests

# The API returns incidents only to the session that created them, so the tests that
# call a running server share one session.
TEST_SESSION = "test-session-0123456789-0123456789"


@pytest.fixture(autouse=True)
def session_header(monkeypatch):
    send = requests.Session.request

    def request(self, method, url, **kwargs):
        kwargs["headers"] = {"X-Session-ID": TEST_SESSION, **(kwargs.get("headers") or {})}
        return send(self, method, url, **kwargs)

    monkeypatch.setattr(requests.Session, "request", request)
