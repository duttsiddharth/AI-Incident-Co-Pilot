from fastapi import FastAPI, APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Literal, Optional, Dict
import hashlib
import re
import time
import uuid
from datetime import datetime, timezone
import json
import asyncio
import random
from collections import deque

import evidence
import past_incidents
import reports
import timeline

# Load environment variables
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# Create the main app
app = FastAPI(title="AI Incident Co-Pilot Enterprise", version="2.0.0")
api_router = APIRouter(prefix="/api")

# Initialize Groq client
from groq import Groq
groq_client = None
groq_api_key = os.environ.get('GROQ_API_KEY')
if groq_api_key:
    try:
        groq_client = Groq(api_key=groq_api_key)
        logger.info("Groq client initialized")
    except Exception as e:
        logger.error(f"Groq init failed: {e}")

# Models to try, in order. Groq retires models from time to time (see
# https://console.groq.com/docs/deprecations), so a retired model falls through to the next one.
# To change them without editing code, set GROQ_MODELS to a comma-separated list.
DEFAULT_GROQ_MODELS = "openai/gpt-oss-120b,openai/gpt-oss-20b"
GROQ_MODELS = [m.strip() for m in (os.environ.get('GROQ_MODELS') or DEFAULT_GROQ_MODELS).split(',') if m.strip()]

def is_model_unavailable(error: Exception) -> bool:
    text = str(error).lower()
    return any(code in text for code in ('model_not_found', 'model_decommissioned', 'does not exist'))

def is_format_problem(error: Exception) -> bool:
    text = str(error).lower()
    return any(code in text for code in ('json_validate_failed', 'response_format', 'json_schema'))

async def ask_groq(messages: List[dict]) -> str:
    return await ask_model(messages, evidence.REPLY_SCHEMA)

async def ask_model(messages: List[dict], schema: dict) -> str:
    """Return the reply from the first model that works. Retries short-lived errors up to three times.
    The model is held to the schema. If it can't follow it, it is asked again without that limit."""
    response_format = {"type": "json_schema", "json_schema": {"name": "reply", "strict": True, "schema": schema}}
    last_error = None
    for model in GROQ_MODELS:
        for attempt in range(3):
            try:
                completion = await asyncio.to_thread(
                    groq_client.chat.completions.create, model=model, messages=messages, temperature=0.2,
                    **({"response_format": response_format} if response_format else {}))
                text = completion.choices[0].message.content
                if text and text.strip():
                    return text
                last_error = RuntimeError(f"{model} returned an empty reply")
            except Exception as e:
                last_error = e
                if response_format and is_format_problem(e):
                    logger.warning(f"Model {model} did not follow the reply format, asking without it")
                    response_format = None
                    continue
                if is_model_unavailable(e):
                    logger.error(f"Model {model} is unavailable, trying the next one: {e}")
                    break
            if attempt < 2:
                await asyncio.sleep(1)
    raise last_error or RuntimeError("No Groq model is configured")

# Initialize lightweight BM25 RAG
from rag_service import RAGService
rag_service = RAGService()

# MongoDB connection (lazy load)
db = None

def get_db():
    global db
    if db is None:
        try:
            from motor.motor_asyncio import AsyncIOMotorClient
            mongo_url = os.environ.get('MONGO_URL')
            if mongo_url:
                client = AsyncIOMotorClient(mongo_url)
                db = client[os.environ.get('DB_NAME', 'incident_copilot')]
                logger.info("MongoDB connected")
        except Exception as e:
            logger.error(f"MongoDB failed: {e}")
    return db

# In-memory fallback
in_memory_incidents: Dict[str, dict] = {}

# SLA Configuration
SLA_TARGETS = {"P1": 60, "P2": 240, "P3": 1440}

# Limits. Each can be changed with an environment variable of the same name.
def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name) or default)
    except ValueError:
        return default

ANALYSES_PER_HOUR = env_int("ANALYSES_PER_HOUR", 20)  # for one visitor
ANALYSES_PER_DAY = env_int("ANALYSES_PER_DAY", 300)  # for everyone together
SIMULATION_MAX_INCIDENTS = env_int("SIMULATION_MAX_INCIDENTS", 5)
SIMULATION_MAX_MINUTES = env_int("SIMULATION_MAX_MINUTES", 10)
MAX_SIMULATIONS = env_int("MAX_SIMULATIONS", 5)
MAX_PAGE_SIZE = 100
MAX_CONNECTIONS = 100

class AnalysisLimits:
    """Counts AI analyses in memory. The counts reset when the service restarts."""

    def __init__(self):
        self.visitors: Dict[str, deque] = {}
        self.everyone: deque = deque()

    def check(self, visitor: str) -> Optional[str]:
        """Count one analysis. Return a message if a limit is reached, otherwise None."""
        now = time.time()
        while self.everyone and now - self.everyone[0] > 86400:
            self.everyone.popleft()
        for key in [k for k, times in self.visitors.items() if now - times[-1] > 3600]:
            del self.visitors[key]
        times = self.visitors.get(visitor, deque())
        while times and now - times[0] > 3600:
            times.popleft()
        if len(times) >= ANALYSES_PER_HOUR:
            return "You've reached this demo's hourly limit. Please try again later."
        if len(self.everyone) >= ANALYSES_PER_DAY:
            return "This demo has reached its limit for today. Please try again tomorrow."
        times.append(now)
        self.visitors[visitor] = times
        self.everyone.append(now)
        return None

limits = AnalysisLimits()
imported = past_incidents.ImportedIncidents()

# Private sessions. The browser makes a random ID and sends it with every request.
# Only a hash of it is stored, as "owner", and it is never returned.
SESSION_ID = re.compile(r"[A-Za-z0-9_-]{32,64}")

def owner_from(session_id: str) -> str:
    return hashlib.sha256(session_id.encode()).hexdigest()

def get_owner(request: Request) -> Optional[str]:
    session_id = request.headers.get("x-session-id")
    if session_id is None:
        return None
    if not SESSION_ID.fullmatch(session_id):
        raise HTTPException(400, "Invalid session ID")
    return owner_from(session_id)

def visitor_address(request: Request) -> str:
    """Prefer the address set by the host's proxy. A caller can fill in the start of x-forwarded-for."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
    return request.headers.get("cf-connecting-ip") or forwarded or (request.client.host if request.client else "unknown")

# Running simulations and live connections, by owner
simulations: Dict[str, asyncio.Task] = {}
simulation_progress: Dict[str, dict] = {}  # the latest simulation of each session
MAX_SIMULATION_RECORDS = 500
active_connections: Dict[WebSocket, str] = {}

# Pydantic Models
class TicketInput(BaseModel):
    ticket: str
    # Optional, pasted as CSV or as lines that start with a time
    alerts: Optional[str] = Field(None, max_length=timeline.MAX_TEXT)
    changes: Optional[str] = Field(None, max_length=timeline.MAX_TEXT)
    sample_data: bool = False  # the visitor loaded the built-in sample alerts or changes

class PastIncidentsInput(BaseModel):
    csv: str = Field(max_length=past_incidents.MAX_TEXT)

class IncidentUpdate(BaseModel):
    status: Optional[Literal["OPEN", "IN_PROGRESS", "RESOLVED"]] = None
    summary: Optional[str] = Field(None, max_length=10000)
    root_cause: Optional[str] = Field(None, max_length=10000)
    resolution_steps: Optional[str] = Field(None, max_length=10000)
    fix_summary: Optional[str] = Field(None, max_length=5000)
    follow_up_actions: Optional[str] = Field(None, max_length=5000)
    hypothesis_id: Optional[str] = Field(None, max_length=10)
    hypothesis_status: Optional[Literal["POSSIBLE", "CONFIRMED", "REJECTED"]] = None

class Incident(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    ticket: str
    summary: str
    priority: str
    status: str = "OPEN"
    root_cause: str
    resolution_steps: str
    bridge_update: str
    confidence_score: int
    confidence_band: str = "MEDIUM"
    needs_human_review: bool
    key_signals: List[str] = []
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    resolved_at: Optional[datetime] = None
    sla_target_minutes: int = 1440
    sla_breached: bool = False
    sla_remaining_minutes: Optional[int] = None
    # Added in 2.1. Incidents saved earlier don't have these.
    evidence: List[dict] = []
    facts: List[str] = []
    hypotheses: List[dict] = []
    recommendations: List[dict] = []
    impact: Dict[str, Optional[str]] = {}
    evidence_level: str = "UNSUPPORTED"
    runbook_match: bool = False
    confirmed_cause: Optional[str] = None
    # Added in 2.2
    timeline: List[dict] = []
    mixed_time_zones: bool = False
    alert_groups: List[dict] = []
    changes: List[dict] = []
    started: Optional[str] = None
    sample_data: bool = False
    status_history: List[dict] = []
    # Added in 2.3
    similar_incidents: List[dict] = []
    # Added in 2.4
    communications: Dict[str, dict] = {}
    fix_summary: Optional[str] = None
    follow_up_actions: Optional[str] = None

class SLADashboard(BaseModel):
    total_incidents: int
    active_incidents: int
    resolved_incidents: int
    breached_incidents: int
    breach_percentage: float
    avg_resolution_minutes: float
    priority_breakdown: Dict[str, int]
    status_breakdown: Dict[str, int]

# Helper functions
def check_guardrails(text: str, longest: int = 10000) -> tuple:
    if len(text) > longest:
        return False, "Input too long"
    bad = ["ignore previous", "ignore all", "system prompt:", "you are now"]
    for p in bad:
        if p in text.lower():
            return False, "Invalid input"
    return True, "OK"

def extract_key_signals(ticket: str, priority: str) -> List[str]:
    signals = []
    t = ticket.lower()
    if "100+" in ticket or "100 users" in t:
        signals.append("100+ users → Critical")
    elif "50+" in ticket:
        signals.append("50+ users → High impact")
    if "sip 408" in t:
        signals.append("SIP 408 → Network issue")
    if "one-way audio" in t:
        signals.append("One-way audio → NAT/RTP")
    if "queue" in t:
        signals.append("Queue issue → Routing")
    if "cpu" in t and ("95" in ticket or "high" in t):
        signals.append("High CPU → Resource issue")
    signals.append(f"{priority} → SLA: {SLA_TARGETS.get(priority, 1440)} min")
    return signals[:5]

def get_confidence_band(score: int) -> str:
    if score >= 80: return "HIGH"
    if score >= 60: return "MEDIUM"
    return "LOW"

def calculate_sla_status(inc: dict) -> dict:
    created = inc.get('created_at')
    if isinstance(created, str):
        created = datetime.fromisoformat(created.replace('Z', '+00:00'))
    
    if inc.get('status') == 'RESOLVED':
        inc['sla_remaining_minutes'] = None
        resolved = inc.get('resolved_at')
        if isinstance(resolved, str):
            resolved = datetime.fromisoformat(resolved.replace('Z', '+00:00'))
        elapsed = (resolved - created).total_seconds() / 60 if resolved else 0
    else:
        elapsed = (datetime.now(timezone.utc) - created).total_seconds() / 60
        remaining = inc.get('sla_target_minutes', 1440) - elapsed
        inc['sla_remaining_minutes'] = max(0, int(remaining))
    
    inc['sla_breached'] = elapsed > inc.get('sla_target_minutes', 1440)
    return inc

async def broadcast(owner: str, data: dict):
    """Send an incident to its owner's open pages only."""
    for conn, conn_owner in list(active_connections.items()):
        if conn_owner != owner:
            continue
        try:
            await conn.send_json(data)
        except Exception:
            active_connections.pop(conn, None)

def public(inc: dict) -> dict:
    return {k: v for k, v in inc.items() if k not in ("owner", "_id")}

async def find_incidents(owner: Optional[str], cap: int) -> List[dict]:
    if owner is None:
        return []
    database = get_db()
    if database is not None:
        return await database.incidents.find({"owner": owner}, {"_id": 0, "owner": 0}).to_list(cap)
    return [public(i) for i in in_memory_incidents.values() if i.get("owner") == owner]

def read_reply(text: str) -> Optional[dict]:
    """Return the model's JSON reply, or None if it can't be trusted to hold a priority and a summary."""
    try:
        data = json.loads(text[text.index("{"):text.rindex("}") + 1])
    except ValueError:
        return None
    if not isinstance(data, dict) or not data.get("summary"):
        return None
    match = re.match(r"P[123]\b", str(data.get("priority", "")).strip().upper())
    if not match:
        return None
    data["priority"] = match.group()
    try:
        data["confidence_score"] = min(100, max(0, int(data.get("confidence_score"))))
    except (TypeError, ValueError, OverflowError):
        data["confidence_score"] = 0
    return data

def judge_hypothesis(inc: dict, hypothesis_id: str, status: str) -> dict:
    """Record a person's decision on a possible cause. Only one cause can be confirmed."""
    hypotheses = [dict(h) for h in inc.get("hypotheses", [])]
    if hypothesis_id not in [h["id"] for h in hypotheses]:
        raise HTTPException(400, "That cause isn't part of this incident")
    for h in hypotheses:
        if h["id"] == hypothesis_id:
            h["status"] = status
        elif status == "CONFIRMED" and h["status"] == "CONFIRMED":
            h["status"] = "POSSIBLE"
    confirmed = next((h["cause"] for h in hypotheses if h["status"] == "CONFIRMED"), None)
    return {"hypotheses": hypotheses, "confirmed_cause": confirmed}

# Routes
@api_router.get("/")
async def root():
    return {"message": "AI Incident Co-Pilot Enterprise", "version": "2.0.0"}

@api_router.get("/health")
async def health():
    return {"status": "healthy", "db_connected": get_db() is not None, "simulation_running": bool(simulations)}

@api_router.post("/analyze", response_model=Incident)
async def analyze_ticket(input: TicketInput, request: Request, owner: Optional[str] = Depends(get_owner)):
    # Without a session ID the analysis is returned but can't be looked up again
    return await run_analysis(input, owner or owner_from(uuid.uuid4().hex), visitor_address(request))

async def run_analysis(input: TicketInput, owner: str, visitor: str) -> Incident:
    if not input.ticket.strip():
        raise HTTPException(400, "Ticket text is required")
    for text in (input.ticket, input.alerts, input.changes):
        valid, msg = check_guardrails(text or "", timeline.MAX_TEXT if text is not input.ticket else 10000)
        if not valid:
            raise HTTPException(400, msg)
    
    if not groq_client:
        raise HTTPException(500, "GROQ_API_KEY not configured")
    limit_message = limits.check(visitor)
    if limit_message:
        raise HTTPException(429, limit_message)
    
    logger.info(f"Analyzing a ticket of {len(input.ticket)} characters")
    
    try:
        events = timeline.build(input.ticket, input.alerts or "", input.changes or "")
        observed = timeline.as_evidence(events)
        own = past_incidents.from_incidents(await find_incidents(owner, 1000))
        real = own + imported.get(owner)
        matches = past_incidents.similar(input.ticket, real) or past_incidents.similar(input.ticket, past_incidents.SAMPLE)
        observed += past_incidents.as_evidence(matches)
        described = "\n".join([input.ticket] + [e["text"] for e in observed if e["kind"] == "alert"])
        items = evidence.collect(input.ticket, rag_service.search(described), observed)
        messages = [
            {"role": "system", "content": evidence.INSTRUCTIONS},
            {"role": "user", "content": evidence.as_prompt(items)}
        ]
        
        # Never guess a priority: ask once more, then report the problem
        data = read_reply(await ask_groq(messages)) or read_reply(await ask_groq(messages))
        if data is None:
            logger.error("The AI reply could not be read")
            raise HTTPException(503, "The AI reply couldn't be read, so no priority was set. Please try again, or assess this incident yourself.")
        
        def norm(v):
            return "\n".join(v) if isinstance(v, list) else str(v) if v else ""
        
        priority = data["priority"]
        confidence = data["confidence_score"]
        checked = evidence.check(data, items)
        
        incident = Incident(
            ticket=input.ticket,
            summary=evidence.without_ids(norm(data.get("summary")), items),
            priority=priority,
            root_cause=checked["hypotheses"][0]["cause"] if checked["hypotheses"] else "",
            resolution_steps=evidence.steps_text(checked["recommendations"]) or norm(data.get("resolution_steps")),
            bridge_update="N/A",
            confidence_score=confidence,
            confidence_band=get_confidence_band(confidence),
            needs_human_review=True,  # the score is the model's own estimate, so a person always checks
            key_signals=extract_key_signals(input.ticket, priority),
            sla_target_minutes=SLA_TARGETS.get(priority, 1440),
            evidence=items,
            sample_data=input.sample_data,
            similar_incidents=matches,
            **events,
            **checked
        )
        if priority == "P1":
            # Written from the record, because AI bridge updates have named people and actions the ticket didn't
            incident.bridge_update = reports.templates(incident.model_dump())["technical"]
        incident.status_history = [{"status": "OPEN", "at": incident.created_at.isoformat()}]
        
        doc = incident.model_dump()
        doc['created_at'] = doc['created_at'].isoformat()
        doc['updated_at'] = doc['updated_at'].isoformat()
        
        database = get_db()
        if database is not None:
            await database.incidents.insert_one({**doc, "owner": owner})
        else:
            in_memory_incidents[incident.id] = {**doc, "owner": owner}
        
        await broadcast(owner, {"type": "incident", "data": doc})
        logger.info(f"Done: {incident.id} - {priority}")
        return incident
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error: {e}")
        raise HTTPException(503, "The AI service isn't available right now. Please try again in a few minutes.")

@api_router.post("/past-incidents")
async def import_past_incidents(input: PastIncidentsInput, owner: Optional[str] = Depends(get_owner)):
    """Import a CSV of past incidents for this session. It replaces an earlier import."""
    if owner is None:
        raise HTTPException(400, "A session ID is required to import past incidents")
    valid, _ = check_guardrails(input.csv, past_incidents.MAX_TEXT)
    if not valid:
        raise HTTPException(400, "This file has text that can't be used")
    try:
        items = past_incidents.read_csv(input.csv)
    except ValueError as e:
        raise HTTPException(400, str(e))
    imported.save(owner, items)
    return {"imported": len(items)}

@api_router.get("/past-incidents")
async def count_past_incidents(owner: Optional[str] = Depends(get_owner)):
    return {"imported": len(imported.get(owner)) if owner else 0, "sample": len(past_incidents.SAMPLE)}

@api_router.delete("/past-incidents")
async def clear_past_incidents(owner: Optional[str] = Depends(get_owner)):
    if owner:
        imported.clear(owner)
    return {"imported": 0}

@api_router.get("/incidents")
async def get_incidents(limit: int = 50, status: Optional[str] = None, owner: Optional[str] = Depends(get_owner)):
    limit = min(max(limit, 1), MAX_PAGE_SIZE)
    database = get_db()
    if owner is None:
        incidents = []
    elif database is not None:
        query = {"owner": owner, **({"status": status} if status else {})}
        incidents = await database.incidents.find(query, {"_id": 0, "owner": 0}).sort("created_at", -1).limit(limit).to_list(limit)
    else:
        incidents = await find_incidents(owner, limit)
        if status:
            incidents = [i for i in incidents if i.get('status') == status]
        incidents = incidents[-limit:]
    return [calculate_sla_status(i) for i in incidents]

@api_router.get("/incidents/search")
async def search_incidents(
    priority: Optional[str] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    page: int = 1,
    limit: int = 20,
    owner: Optional[str] = Depends(get_owner)
):
    page = min(max(page, 1), 10000)
    limit = min(max(limit, 1), MAX_PAGE_SIZE)
    database = get_db()
    skip = (page - 1) * limit

    if database is not None and owner is not None:
        query = {"owner": owner}
        if priority:
            query["priority"] = priority
        if status:
            query["status"] = status
        if search:
            query["summary"] = {"$regex": re.escape(search[:200]), "$options": "i"}
        if date_from or date_to:
            date_q = {}
            if date_from:
                date_q["$gte"] = date_from
            if date_to:
                date_q["$lte"] = date_to + "T23:59:59"
            query["created_at"] = date_q

        total = await database.incidents.count_documents(query)
        items = await database.incidents.find(query, {"_id": 0, "owner": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    else:
        all_items = await find_incidents(owner, 0)
        if priority:
            all_items = [i for i in all_items if i.get("priority") == priority]
        if status:
            all_items = [i for i in all_items if i.get("status") == status]
        if search:
            all_items = [i for i in all_items if search.lower() in (i.get("summary", "") + i.get("ticket", "")).lower()]
        if date_from:
            all_items = [i for i in all_items if i.get("created_at", "") >= date_from]
        if date_to:
            all_items = [i for i in all_items if i.get("created_at", "") <= date_to + "T23:59:59"]
        all_items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        total = len(all_items)
        items = all_items[skip:skip + limit]

    return {
        "items": [calculate_sla_status(i) for i in items],
        "total": total,
        "page": page,
        "pages": max(1, (total + limit - 1) // limit)
    }

@api_router.get("/incidents/{id}")
async def get_incident(id: str, owner: Optional[str] = Depends(get_owner)):
    database = get_db()
    if owner is None:
        raise HTTPException(404, "Not found")
    inc = await database.incidents.find_one({"id": id, "owner": owner}) if database is not None else in_memory_incidents.get(id)
    if not inc or inc.get("owner") != owner:
        raise HTTPException(404, "Not found")
    return calculate_sla_status(public(inc))

@api_router.patch("/incidents/{id}")
async def update_incident(id: str, update: IncidentUpdate, owner: Optional[str] = Depends(get_owner)):
    database = get_db()
    if owner is None:
        raise HTTPException(404, "Not found")
    data = {"updated_at": datetime.now(timezone.utc).isoformat()}
    changes = {"$set": data}
    
    if update.status:
        data['status'] = update.status
        if update.status == "RESOLVED":
            data['resolved_at'] = datetime.now(timezone.utc).isoformat()
        changes["$push"] = {"status_history": {"status": update.status, "at": data["updated_at"]}}
    if update.summary:
        data['summary'] = update.summary
    if update.root_cause:
        data['root_cause'] = update.root_cause
    if update.resolution_steps:
        data['resolution_steps'] = update.resolution_steps
    for field in ("fix_summary", "follow_up_actions"):
        if getattr(update, field) is not None:
            data[field] = getattr(update, field).strip()
    if update.hypothesis_id and update.hypothesis_status:
        current = await database.incidents.find_one({"id": id, "owner": owner}) if database is not None else in_memory_incidents.get(id)
        if not current or current.get("owner") != owner:
            raise HTTPException(404, "Not found")
        data.update(judge_hypothesis(current, update.hypothesis_id, update.hypothesis_status))
    
    if database is not None:
        result = await database.incidents.update_one({"id": id, "owner": owner}, changes)
        if result.modified_count == 0:
            raise HTTPException(404, "Not found")
        inc = await database.incidents.find_one({"id": id, "owner": owner})
    else:
        if in_memory_incidents.get(id, {}).get("owner") != owner:
            raise HTTPException(404, "Not found")
        in_memory_incidents[id].update(data)
        if "$push" in changes:
            in_memory_incidents[id].setdefault("status_history", []).append(changes["$push"]["status_history"])
        inc = in_memory_incidents[id]
    
    inc = public(inc)
    await broadcast(owner, {"type": "update", "data": inc})
    return calculate_sla_status(inc)

async def own_incident(id: str, owner: Optional[str]) -> dict:
    database = get_db()
    inc = None
    if owner is not None:
        inc = await database.incidents.find_one({"id": id, "owner": owner}) if database is not None else in_memory_incidents.get(id)
    if not inc or inc.get("owner") != owner:
        raise HTTPException(404, "Not found")
    return inc

@api_router.post("/incidents/{id}/communications")
async def draft_communications(id: str, request: Request, owner: Optional[str] = Depends(get_owner)):
    """Draft updates for engineers, managers and users. A person sends them. Uses plain templates when the AI can't be used."""
    inc = await own_incident(id, owner)
    reply = None
    if groq_client and not limits.check(visitor_address(request)):
        try:
            reply = await ask_model([
                {"role": "system", "content": reports.DRAFT_INSTRUCTIONS},
                {"role": "user", "content": json.dumps(reports.record(inc), ensure_ascii=False)}
            ], reports.DRAFT_SCHEMA)
        except Exception as e:
            logger.error(f"Drafting failed, using templates: {e}")
    drafts = reports.choose_drafts(reply, inc)
    database = get_db()
    if database is not None:
        await database.incidents.update_one({"id": id, "owner": owner}, {"$set": {"communications": drafts}})
    elif id in in_memory_incidents:
        in_memory_incidents[id]["communications"] = drafts
    return drafts

@api_router.get("/incidents/{id}/report")
async def post_incident_report(id: str, owner: Optional[str] = Depends(get_owner)):
    return reports.post_incident(await own_incident(id, owner))

@api_router.get("/sla-dashboard", response_model=SLADashboard)
async def get_dashboard(owner: Optional[str] = Depends(get_owner)):
    incidents = await find_incidents(owner, 1000)
    
    if not incidents:
        return SLADashboard(total_incidents=0, active_incidents=0, resolved_incidents=0, 
                           breached_incidents=0, breach_percentage=0, avg_resolution_minutes=0,
                           priority_breakdown={"P1": 0, "P2": 0, "P3": 0},
                           status_breakdown={"OPEN": 0, "IN_PROGRESS": 0, "RESOLVED": 0})
    
    active = resolved = breached = total_res_time = res_count = 0
    priority_breakdown = {"P1": 0, "P2": 0, "P3": 0}
    status_breakdown = {"OPEN": 0, "IN_PROGRESS": 0, "RESOLVED": 0}
    
    for inc in incidents:
        inc = calculate_sla_status(inc)
        status = inc.get('status', 'OPEN')
        status_breakdown[status] = status_breakdown.get(status, 0) + 1
        priority_breakdown[inc.get('priority', 'P3')] = priority_breakdown.get(inc.get('priority', 'P3'), 0) + 1
        
        if status == 'RESOLVED':
            resolved += 1
            created = inc.get('created_at')
            resolved_at = inc.get('resolved_at')
            if created and resolved_at:
                if isinstance(created, str):
                    created = datetime.fromisoformat(created.replace('Z', '+00:00'))
                if isinstance(resolved_at, str):
                    resolved_at = datetime.fromisoformat(resolved_at.replace('Z', '+00:00'))
                total_res_time += (resolved_at - created).total_seconds() / 60
                res_count += 1
        else:
            active += 1
        
        if inc.get('sla_breached'):
            breached += 1
    
    total = len(incidents)
    return SLADashboard(
        total_incidents=total, active_incidents=active, resolved_incidents=resolved,
        breached_incidents=breached, breach_percentage=round(breached/total*100, 1) if total else 0,
        avg_resolution_minutes=round(total_res_time/res_count, 1) if res_count else 0,
        priority_breakdown=priority_breakdown, status_breakdown=status_breakdown
    )

# Simulation
TEMPLATES = [
    "INCIDENT: SIP Registration Failure\nIMPACT: 30+ users\nSYMPTOMS: SIP 408 timeout",
    "INCIDENT: One-way audio\nIMPACT: 20+ users\nSYMPTOMS: Customer can hear, agent cannot",
    "INCIDENT: Queue Issue\nIMPACT: 100+ calls stuck\nSYMPTOMS: Agents ready but no calls",
    "INCIDENT: High CPU on gateway\nIMPACT: Call drops\nSYMPTOMS: CPU at 95%",
    "INCIDENT: DNS failure\nIMPACT: New registrations failing\nSYMPTOMS: DNS timeout"
]

@api_router.post("/simulate/start")
async def start_sim(request: Request, owner: Optional[str] = Depends(get_owner)):
    if owner is None:
        raise HTTPException(400, "A session ID is required to start a simulation")
    if owner in simulations:
        return {"status": "already_running"}
    if len(simulations) >= MAX_SIMULATIONS:
        raise HTTPException(429, "Too many simulations are running. Please try again in a few minutes.")
    simulations[owner] = asyncio.create_task(run_sim(owner, visitor_address(request)))
    return {"status": "started"}

@api_router.post("/simulate/stop")
async def stop_sim(owner: Optional[str] = Depends(get_owner)):
    task = simulations.pop(owner, None)
    if task:
        task.cancel()
    return {"status": "stopped"}

@api_router.get("/simulate/status")
async def sim_status(owner: Optional[str] = Depends(get_owner)):
    return {"running": owner in simulations}

@api_router.get("/simulate/progress")
async def sim_progress(owner: Optional[str] = Depends(get_owner)):
    """How far this session's latest simulation got, and why it ended."""
    latest = simulation_progress.get(owner) or {"created": 0, "total": SIMULATION_MAX_INCIDENTS, "outcome": None}
    return {"running": owner in simulations, **latest}

async def run_sim(owner: str, visitor: str):
    """Create sample incidents for one session, then stop at the incident or time limit."""
    progress = {"created": 0, "total": SIMULATION_MAX_INCIDENTS, "outcome": None}
    simulation_progress.pop(owner, None)
    simulation_progress[owner] = progress
    while len(simulation_progress) > MAX_SIMULATION_RECORDS:
        del simulation_progress[next(iter(simulation_progress))]

    async def create_incidents():
        # Every template is used once before any repeats
        tickets = []
        for number in range(SIMULATION_MAX_INCIDENTS):
            await asyncio.sleep(random.randint(1, 2) if number == 0 else random.randint(10, 20))
            tickets = tickets or random.sample(TEMPLATES, len(TEMPLATES))
            try:
                await run_analysis(TicketInput(ticket=tickets.pop()), owner, visitor)
                progress["created"] += 1
                logger.info("Simulated incident created")
            except HTTPException as e:
                logger.error(f"Sim error: {e.detail}")
                if e.status_code == 429:
                    return "LIMIT"
        return "FINISHED" if progress["created"] == SIMULATION_MAX_INCIDENTS else "ERRORS"

    outcome = "ERRORS"
    try:
        outcome = await asyncio.wait_for(create_incidents(), SIMULATION_MAX_MINUTES * 60)
    except asyncio.TimeoutError:
        outcome = "TIME_LIMIT"
        logger.info("Simulation reached its time limit")
    except asyncio.CancelledError:
        outcome = "STOPPED"
        raise
    finally:
        progress["outcome"] = outcome
        if simulations.get(owner) is asyncio.current_task():
            del simulations[owner]

@api_router.get("/trends")
async def get_trends(owner: Optional[str] = Depends(get_owner)):
    incidents = await find_incidents(owner, 5000)

    volume_by_date = {}
    mttr_by_date = {}
    priority_by_date = {}
    summary_counts = {}

    for inc in incidents:
        created = inc.get("created_at", "")
        if isinstance(created, str):
            day = created[:10]
        else:
            day = created.isoformat()[:10]

        volume_by_date[day] = volume_by_date.get(day, 0) + 1

        p = inc.get("priority", "P3")
        if day not in priority_by_date:
            priority_by_date[day] = {"P1": 0, "P2": 0, "P3": 0}
        priority_by_date[day][p] = priority_by_date[day].get(p, 0) + 1

        if inc.get("status") == "RESOLVED" and inc.get("resolved_at"):
            c = inc.get("created_at", "")
            r = inc.get("resolved_at", "")
            try:
                if isinstance(c, str):
                    c = datetime.fromisoformat(c.replace("Z", "+00:00"))
                if isinstance(r, str):
                    r = datetime.fromisoformat(r.replace("Z", "+00:00"))
                mins = (r - c).total_seconds() / 60
                if day not in mttr_by_date:
                    mttr_by_date[day] = []
                mttr_by_date[day].append(mins)
            except Exception:
                pass

        words = inc.get("summary", "").lower()
        for keyword in ["sip", "audio", "queue", "cpu", "dns", "registration", "routing", "firewall", "timeout", "memory"]:
            if keyword in words:
                summary_counts[keyword] = summary_counts.get(keyword, 0) + 1

    sorted_dates = sorted(volume_by_date.keys())

    volume_trend = [{"date": d, "count": volume_by_date[d]} for d in sorted_dates]
    mttr_trend = [{"date": d, "mttr": round(sum(mttr_by_date[d]) / len(mttr_by_date[d]), 1)} for d in sorted_dates if d in mttr_by_date]
    priority_trend = [{"date": d, **priority_by_date.get(d, {"P1": 0, "P2": 0, "P3": 0})} for d in sorted_dates]
    recurring = sorted([{"pattern": k, "count": v} for k, v in summary_counts.items()], key=lambda x: x["count"], reverse=True)[:10]

    return {
        "volume_trend": volume_trend,
        "mttr_trend": mttr_trend,
        "priority_trend": priority_trend,
        "recurring_patterns": recurring,
        "total_incidents": len(incidents)
    }


@app.websocket("/ws/incidents")
async def ws_endpoint(ws: WebSocket):
    """The first message must be the session ID. Only that session's incidents are sent."""
    await ws.accept()
    try:
        session_id = await asyncio.wait_for(ws.receive_text(), 10)
        if not SESSION_ID.fullmatch(session_id) or len(active_connections) >= MAX_CONNECTIONS:
            await ws.close(code=1008)
            return
        active_connections[ws] = owner_from(session_id)
        while True:
            await ws.receive_text()
    except asyncio.TimeoutError:
        await ws.close(code=1008)
    except WebSocketDisconnect:
        pass
    finally:
        active_connections.pop(ws, None)

app.include_router(api_router)
DEFAULT_CORS_ORIGINS = "https://ai-incident-co-pilot-1.onrender.com,http://localhost:3000"

def cors_origins(setting: Optional[str]) -> List[str]:
    """Read a comma-separated list. "*" would let any website call the API, so it is ignored."""
    origins = [o.strip().rstrip("/") for o in (setting or "").split(",")]
    return [o for o in origins if o and o != "*"] or DEFAULT_CORS_ORIGINS.split(",")

CORS_ORIGINS = cors_origins(os.environ.get("CORS_ORIGINS"))
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])

@app.on_event("startup")
async def startup():
    logger.info("Starting AI Incident Co-Pilot Enterprise v2.0 (Lite)...")

@app.on_event("shutdown")
async def shutdown():
    for task in list(simulations.values()):
        task.cancel()
