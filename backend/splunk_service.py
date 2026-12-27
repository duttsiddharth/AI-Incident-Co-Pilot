import os
from pathlib import Path

import requests
from dotenv import load_dotenv
from requests.auth import HTTPBasicAuth
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

# Set these in backend/.env, which stays on your computer and out of Git
load_dotenv(Path(__file__).parent / ".env")
SPLUNK_URL = os.environ.get("SPLUNK_URL", "https://localhost:8089")
SPLUNK_USER = os.environ.get("SPLUNK_USER", "")
SPLUNK_PASSWORD = os.environ.get("SPLUNK_PASSWORD", "")

def search_splunk(query):
    url = f"{SPLUNK_URL}/services/search/jobs/export"

    data = {
        "search": query,
        "output_mode": "json"
    }

    response = requests.post(
        url,
        data=data,
        auth=HTTPBasicAuth(SPLUNK_USER, SPLUNK_PASSWORD),
        verify=False
    )

    return response.text
