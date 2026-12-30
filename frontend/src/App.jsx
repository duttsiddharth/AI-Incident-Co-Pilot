import { useState, useEffect, useCallback } from "react";
import MonitoringDashboard from './components/ui/MonitoringDashboard';
import { Card, Empty, IconTile, Loading, PriorityBadge, StatusBadge } from "./components/kit";
import { EvidenceLevel, editedCause, editedSteps, levelLabel } from "./components/incident/EvidencePanel";
import IncidentView from "./components/incident/IncidentView";
import ExtraInputs, { EMPTY_EXTRAS } from "./components/incident/ExtraInputs";
import { buildReportPDF } from "./components/incident/reportPdf";
import { ImportPastIncidents, ORIGINS } from "./components/incident/PastIncidents";
import { changeTiming, showTime } from "./components/incident/Timeline";
import axios from "axios";
import {
  ArrowClockwise, CaretLeft, CaretRight, ChartBar, ChartLine, Clipboard, ClipboardText, Clock, ClockCounterClockwise,
  FilePdf, FileText, MagnifyingGlass, Play, Pulse, ShieldCheck, SquaresFour, Stop, Ticket, Timer, TrendUp, UserCheck, WarningCircle, X,
} from "@phosphor-icons/react";
import { Toaster, toast } from "sonner";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { jsPDF } from "jspdf";

const BACKEND_URL = import.meta.env.VITE_API_URL || "";
const API = `${BACKEND_URL}/api`;

// A random ID kept in this browser, so visitors only see their own incidents
const SESSION_KEY = "incident-copilot-session";
const newSessionId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
const getSessionId = () => {
  try {
    const id = localStorage.getItem(SESSION_KEY) || newSessionId();
    localStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return newSessionId(); // storage is blocked, so the session lasts until the page is closed
  }
};
axios.defaults.headers.common["X-Session-ID"] = getSessionId();

const SAMPLE_TICKETS = [
  {
    title: "SIP Registration Failure",
    ticket: `INCIDENT: Multiple users unable to make/receive calls
TIME: Started 10:30 AM EST
IMPACT: 50+ agents in Contact Center unable to login
SYMPTOMS:
- Phones showing "Registering" status
- SIP 408 timeout errors in logs
- CUCM Publisher showing high CPU (95%)
USER REPORTS: "Phone won't connect"
BUSINESS IMPACT: Contact center operations severely impacted`
  },
  {
    title: "Contact Center Queue Issue", 
    ticket: `INCIDENT: Calls not routing to available agents
TIME: Ongoing for past 2 hours
IMPACT: 200+ calls stuck in queue
SYMPTOMS:
- Agent states showing "Ready" in Finesse
- Queue showing 180 calls waiting
- Skill group shows 0 agents available
USER REPORTS: "I'm ready but no calls coming through"
BUSINESS IMPACT: Critical - SLA breached`
  },
  {
    title: "One-Way Audio Issue",
    ticket: `INCIDENT: Intermittent one-way audio on external calls
TIME: Reported by multiple users today
IMPACT: 15+ users experiencing issue
SYMPTOMS:
- Customer can hear agent, agent cannot hear customer
- Issue only on calls going through SBC
USER REPORTS: "Customer keeps saying hello but I can't hear them"`
  }
];

const PRIORITY_COLORS = { P1: "#B91C1C", P2: "#D97706", P3: "#2563EB" };
const STATUS_COLORS = { OPEN: "#B91C1C", IN_PROGRESS: "#D97706", RESOLVED: "#15803D" };
const BRAND = "#2348E8";

const TABS = [
  { id: "analyze", label: "Analyze", icon: ClipboardText, about: "Turn a ticket into possible causes, steps and updates, each with its source." },
  { id: "dashboard", label: "Dashboard", icon: SquaresFour, about: "Open incidents, their priority and the time left on each SLA." },
  { id: "history", label: "History", icon: ClockCounterClockwise, about: "Find an earlier incident by words, priority, status or date." },
  { id: "trends", label: "Trends", icon: ChartLine, about: "How many incidents, how long they take to resolve and what keeps coming back." },
  { id: "monitoring", label: "Monitoring", icon: Pulse, about: "An example of how monitoring tools could sit beside your incidents." },
];

// ── PDF Export ──
const startPDF = (title) => {
  const doc = new jsPDF();
  const margin = 20;
  let y = margin;
  const pw = doc.internal.pageSize.getWidth() - margin * 2;

  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text(title, margin, y);
  y += 10;

  doc.setDrawColor(0);
  doc.setLineWidth(0.5);
  doc.line(margin, y, margin + pw, y);
  y += 8;

  const addSection = (label, value) => {
    if (!value) return;
    if (y > 260) { doc.addPage(); y = margin; }
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(100);
    doc.text(label, margin, y);
    y += 5;
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(0);
    const lines = doc.splitTextToSize(String(value), pw);
    for (const line of lines) {
      if (y > 270) { doc.addPage(); y = margin; }
      doc.text(line, margin, y);
      y += 5;
    }
    y += 4;
  };
  return { doc, addSection };
};

const exportReportPDF = (report, id) => {
  buildReportPDF(report, id).save(`post-incident-report-${id.slice(0, 8)}.pdf`);
  toast.success("Report downloaded");
};

const exportIncidentPDF = (inc) => {
  const { doc, addSection } = startPDF("AI Incident Co-Pilot Report");
  if (inc.sample_data) addSection("NOTE", "This report uses made-up sample alerts or changes, not data from a real system.");
  addSection("PRIORITY", `${inc.priority} | SLA Target: ${inc.sla_target_minutes} min | SLA Breached: ${inc.sla_breached ? "YES" : "NO"}`);
  const source = (id) => inc.evidence?.find((e) => e.id === id);
  const sources = (ids) => ids?.length ? ids.map((id) => source(id)?.kind === "ticket" ? `Ticket item ${id.slice(1)}` : source(id)?.source).join("; ") : "none found";
  addSection("EVIDENCE", `${levelLabel(inc.evidence_level)}${inc.needs_human_review ? " - NEEDS HUMAN REVIEW" : ""}`);
  addSection("SUMMARY", inc.summary);
  if (inc.impact && Object.keys(inc.impact).length) {
    addSection("IMPACT", [["Users", "users"], ["Service", "service"], ["Business effect", "business"]]
      .map(([label, key]) => `${label}: ${source(inc.impact[key])?.text || "Not stated"}`).join("\n"));
  }
  if (inc.facts?.length) addSection("FACTS", inc.facts.map((id) => `- ${source(id)?.text}`).join("\n"));
  addSection("ROOT CAUSE, EDITED BY A PERSON", editedCause(inc));
  if (inc.hypotheses?.length) {
    addSection("CONFIRMED CAUSE", inc.confirmed_cause || "Not confirmed by a person yet");
    addSection("POSSIBLE CAUSES", inc.hypotheses.map((h, i) =>
      `${i + 1}. ${h.cause} (${levelLabel(h.evidence_level)}${h.status === "POSSIBLE" ? "" : `, ${h.status.toLowerCase()} by a person`})\nSources: ${sources(h.sources)}`).join("\n"));
  } else {
    addSection("ROOT CAUSE", inc.root_cause);
  }
  addSection("RESOLUTION STEPS", inc.recommendations?.length && !editedSteps(inc)
    ? inc.recommendations.map((r, i) => `${i + 1}. ${r.action}${r.changes_service ? " [changes a service, get approval first]" : ""}\nSources: ${r.sources.length ? sources(r.sources) : "general advice"}`).join("\n")
    : inc.resolution_steps);
  if (inc.similar_incidents?.length) addSection("SIMILAR PAST INCIDENTS", inc.similar_incidents.map((p) =>
    `- ${p.ref} (${ORIGINS[p.origin]}): ${p.summary}. Cause: ${p.cause || "not recorded"}. Fix: ${p.fix || "not recorded"}`).join("\n"));
  if (inc.timeline?.length) addSection("TIMELINE", inc.timeline.map((e) => `${showTime(e.time)}  ${e.kind}: ${e.component ? `${e.component}: ` : ""}${e.text}`).join("\n"));
  if (inc.changes?.length) addSection("RECENT CHANGES (ORDER IN TIME IS NOT PROOF OF CAUSE)", inc.changes.map((c) => `- ${c.ref} ${c.component}: ${c.text}. ${changeTiming(c)}`).join("\n"));
  if (inc.bridge_update && inc.bridge_update !== "N/A") addSection("BRIDGE UPDATE", inc.bridge_update);
  if (inc.key_signals?.length) addSection("KEY SIGNALS", inc.key_signals.join(", ").replaceAll("→", "-"));
  addSection("CREATED", inc.created_at);
  addSection("TICKET", inc.ticket);

  doc.save(`incident-${inc.id?.slice(0,8) || "report"}.pdf`);
  toast.success("PDF exported");
};

// ── Helpers ──
const formatTime = (minutes) => {
  if (minutes === null || minutes === undefined) return "--";
  const hrs = Math.floor(minutes / 60);
  const mins = Math.floor(minutes % 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
};

const getSLAColor = ({ sla_remaining_minutes: remaining, sla_breached: breached, status }) => {
  if (status === "RESOLVED" && !breached) return "text-green-700";
  if (breached || remaining < 30) return "text-red-700";
  if (remaining < 60) return "text-amber-700";
  return "text-green-700";
};

const slaText = (inc) => inc.sla_breached ? "Breached" : inc.status === "RESOLVED" ? "Met" : `${formatTime(inc.sla_remaining_minutes)} left`;

const formatDate = (iso) => {
  if (!iso) return "--";
  try {
    return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return iso; }
};


/** Counts as labelled bars, which stay readable with only a few incidents */
const Breakdown = ({ title, rows, total }) => (
  <Card title={title}>
    <ul className="space-y-3 text-sm">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-3">
          <span className="truncate">{r.label}</span>
          <span className="h-2 rounded-full bg-canvas overflow-hidden" aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${total ? (r.value / total) * 100 : 0}%`, background: r.color }} /></span>
          <span className="text-right font-semibold tabular-nums">{r.value}</span>
        </li>
      ))}
    </ul>
  </Card>
);

const TICK = { fontSize: 12, fill: "#4A587E" };
const TrendChart = ({ data, legend, decimals, children }) => (
  <ResponsiveContainer width="100%" height={240}>
    <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
      <CartesianGrid vertical={false} stroke="#DFE5F1" />
      <XAxis dataKey="date" tick={TICK} tickLine={false} axisLine={{ stroke: "#DFE5F1" }} />
      <YAxis allowDecimals={Boolean(decimals)} tick={TICK} tickLine={false} axisLine={false} />
      <Tooltip cursor={{ fill: "#E9EFFF" }} contentStyle={{ borderRadius: 8, borderColor: "#DFE5F1", fontSize: 13 }} labelStyle={{ color: "#0F1F47" }} />
      {legend && <Legend iconType="circle" iconSize={8} formatter={(v) => <span style={{ color: "#4A587E", fontSize: 13 }}>{v}</span>} />}
      {children}
    </BarChart>
  </ResponsiveContainer>
);

function App() {
  const [activeTab, setActiveTab] = useState("analyze");
  const [ticketText, setTicketText] = useState("");
  const [extras, setExtras] = useState(EMPTY_EXTRAS);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState(null);
  const [ticketOpen, setTicketOpen] = useState(true);
  const [loadingText, setLoadingText] = useState("");
  
  // Dashboard state
  const [dashboard, setDashboard] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [dashboardError, setDashboardError] = useState(false);
  const [sim, setSim] = useState({ running: false, created: 0, total: 0, outcome: null });
  const [simBusy, setSimBusy] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const [editData, setEditData] = useState({});

  // History state
  const [historyData, setHistoryData] = useState({ items: [], total: 0, page: 1, pages: 1 });
  const [historyFilter, setHistoryFilter] = useState({ priority: "", status: "", search: "", date_from: "", date_to: "" });
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Trends state
  const [trends, setTrends] = useState(null);
  const [trendsLoading, setTrendsLoading] = useState(false);

  // ── Dashboard fetch ──
  const fetchDashboard = useCallback(async () => {
    try {
      const [dashRes, incRes] = await Promise.all([
        axios.get(`${API}/sla-dashboard`),
        axios.get(`${API}/incidents?limit=20`)
      ]);
      setDashboard(dashRes.data);
      setIncidents(incRes.data);
      setDashboardError(false);
    } catch (error) {
      setDashboardError(true);
      console.error("Dashboard fetch error:", error);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "dashboard") {
      fetchDashboard();
      const interval = setInterval(fetchDashboard, 5000);
      return () => clearInterval(interval);
    }
  }, [activeTab, fetchDashboard]);

  // ── Simulation progress ── checked on every tab, on load and until the simulation ends
  const checkSimulation = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API}/simulate/progress`);
      setSim(data);
      return data;
    } catch {
      return null; // the next check tries again
    }
  }, []);

  useEffect(() => { checkSimulation(); }, [checkSimulation]);

  useEffect(() => {
    if (!sim.running) return;
    const interval = setInterval(async () => {
      const latest = await checkSimulation();
      if (latest && !latest.running && latest.outcome !== "STOPPED") {
        const made = `${latest.created} of ${latest.total} sample incidents created`;
        if (latest.outcome === "FINISHED") toast.success(`Simulation finished: ${made}`);
        else toast.warning(`Simulation ended early: ${made}. ${latest.outcome === "LIMIT" ? "The demo's analysis limit was reached." : "Some analyses didn't complete."}`);
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [sim.running, checkSimulation]);

  // Show each new sample incident as soon as it is ready
  useEffect(() => {
    if (activeTab === "dashboard" && sim.created > 0) fetchDashboard();
  }, [activeTab, sim.created, fetchDashboard]);

  // ── History fetch ──
  const fetchHistory = useCallback(async (page = 1) => {
    setHistoryLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 15 });
      if (historyFilter.priority) params.append("priority", historyFilter.priority);
      if (historyFilter.status) params.append("status", historyFilter.status);
      if (historyFilter.search) params.append("search", historyFilter.search);
      if (historyFilter.date_from) params.append("date_from", historyFilter.date_from);
      if (historyFilter.date_to) params.append("date_to", historyFilter.date_to);
      const res = await axios.get(`${API}/incidents/search?${params}`);
      setHistoryData(res.data);
      setHistoryPage(page);
    } catch (error) {
      console.error("History fetch error:", error);
    } finally {
      setHistoryLoading(false);
    }
  }, [historyFilter]);

  useEffect(() => {
    if (activeTab === "history") fetchHistory(1);
  }, [activeTab, fetchHistory]);

  // ── Trends fetch ──
  const fetchTrends = useCallback(async () => {
    setTrendsLoading(true);
    try {
      const res = await axios.get(`${API}/trends`);
      setTrends(res.data);
    } catch (error) {
      console.error("Trends fetch error:", error);
    } finally {
      setTrendsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "trends") fetchTrends();
  }, [activeTab, fetchTrends]);

  // ── Loading animation ──
  useEffect(() => {
    if (isAnalyzing) {
      const texts = ["Reading the ticket...", "Searching the runbooks...", "Comparing possible causes...", "Writing the steps..."];
      let i = 0;
      const interval = setInterval(() => { setLoadingText(texts[i % texts.length]); i++; }, 1500);
      return () => clearInterval(interval);
    }
  }, [isAnalyzing]);

  // ── Actions ──
  const handleAnalyze = async () => {
    if (!ticketText.trim()) { toast.error("Please enter a ticket"); return; }
    setIsAnalyzing(true);
    setTicketOpen(false);
    setResult(null);
    try {
      const response = await axios.post(`${API}/analyze`, { ticket: ticketText, ...extras });
      setResult(response.data);
    } catch (error) {
      setTicketOpen(true);
      toast.error(typeof error.response?.data?.detail === "string" ? error.response.data.detail : "Analysis failed");
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Folding the ticket moves the answer up, so show it from the top
  useEffect(() => { if (!ticketOpen) window.scrollTo(0, 0); }, [ticketOpen, result?.id]);

  const newTicket = () => { setTicketText(""); setExtras(EMPTY_EXTRAS); setResult(null); setTicketOpen(true); };

  const toggleSimulation = async () => {
    setSimBusy(true);
    try {
      if (sim.running) {
        await axios.post(`${API}/simulate/stop`);
        toast.info("Simulation stopped");
      } else {
        await axios.post(`${API}/simulate/start`);
        setActiveTab("dashboard"); // where the new incidents appear
      }
      await checkSimulation();
    } catch (error) {
      toast.error(error.response?.data?.detail || "The simulation couldn't be changed. Please try again.");
    } finally {
      setSimBusy(false);
    }
  };

  // The same incident can be open on the Analyze tab and in the side panel
  const showIncident = (data) => {
    setResult((r) => (r?.id === data.id ? data : r));
    setSelectedIncident((i) => (i?.id === data.id ? data : i));
  };
  const openIncident = (inc) => { setEditMode(false); setEditData({}); setSelectedIncident(inc); };
  const closeIncident = () => { setSelectedIncident(null); setEditMode(false); };

  useEffect(() => {
    if (!selectedIncident) return;
    const onKey = (e) => { if (e.key === "Escape" && !editMode) closeIncident(); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [selectedIncident, editMode]);

  const updateIncidentStatus = async (id, status) => {
    try {
      const { data } = await axios.patch(`${API}/incidents/${id}`, { status });
      toast.success(status === "RESOLVED" ? "Incident resolved" : "Work started");
      showIncident(data);
      fetchDashboard();
    } catch (error) {
      toast.error("Update failed");
    }
  };

  // A person's decision on a possible cause
  const judgeCause = async (id, hypothesis_id, hypothesis_status) => {
    try {
      const { data } = await axios.patch(`${API}/incidents/${id}`, { hypothesis_id, hypothesis_status });
      showIncident(data);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Update failed");
    }
  };

  const saveIncidentEdit = async () => {
    try {
      const { data } = await axios.patch(`${API}/incidents/${selectedIncident.id}`, editData);
      showIncident(data);
      toast.success("Incident updated");
      setEditMode(false);
      fetchDashboard();
    } catch (error) {
      toast.error("Save failed");
    }
  };

  const copyToClipboard = (text) => { navigator.clipboard.writeText(text); toast.success("Copied to clipboard"); };

  const tab = TABS.find((t) => t.id === activeTab);
  const viewProps = {
    url: `${API}/incidents`, onChange: showIncident, onCopy: copyToClipboard, onJudge: judgeCause,
    onStatus: updateIncidentStatus, onExport: exportIncidentPDF, onExportReport: exportReportPDF,
  };
  const simulateButton = (className) => (
    <button data-testid="simulation-toggle" onClick={toggleSimulation} disabled={simBusy} className={className}
      title={sim.running ? "Stop creating sample incidents" : "Creates sample incidents and sends them to the AI. It stops by itself."}>
      {sim.running ? <Stop weight="fill" size={14} /> : <Play weight="fill" size={14} />}
      {simBusy ? "Please wait" : sim.running ? "Stop simulation" : "Start simulation"}
    </button>
  );

  return (
    <div className="min-h-screen lg:pl-20 pb-20 lg:pb-0">
      <Toaster position="bottom-right" mobileOffset={{ bottom: 76 }} richColors />

      {/* A narrow menu on the left of a wide screen, along the bottom of a phone */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-20 bg-ink text-white justify-center z-30" aria-hidden="true">
        <span className="mt-3 w-9 h-9 rounded-lg bg-brand flex items-center justify-center shrink-0"><ShieldCheck size={20} weight="bold" /></span>
      </aside>

      <nav data-testid="nav-tabs" aria-label="Main"
        className="fixed z-40 bottom-0 inset-x-0 flex bg-white border-t border-line lg:right-auto lg:bottom-auto lg:top-[60px] lg:w-20 lg:flex-col lg:gap-1 lg:p-1.5 lg:bg-transparent lg:border-0">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} data-testid={`tab-${id}`} onClick={() => setActiveTab(id)} aria-current={activeTab === id ? "page" : undefined}
            className={`flex-1 lg:flex-none flex flex-col items-center gap-1 px-1 py-2 lg:rounded-lg text-[11px] font-medium transition-colors -outline-offset-2 ${
              activeTab === id ? "text-brand lg:text-white lg:bg-white/10" : "text-soft lg:text-[#B9CBF3] lg:hover:bg-white/5 lg:hover:text-white"}`}>
            <Icon size={20} weight={activeTab === id ? "fill" : "regular"} /> {label}
          </button>
        ))}
      </nav>

      <header className="sticky top-0 z-20 bg-white border-b border-line">
        <div className="lg:h-[60px] px-4 sm:px-6 py-3 lg:py-0 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-soft">AI Incident Co-Pilot</p>
            <div className="flex items-center gap-2 leading-tight"><h1 className="text-lg font-semibold leading-tight">{tab.label}</h1><span className="lg:hidden chip bg-amber-100 text-amber-900">Prototype</span>
              <span className="hidden xl:inline text-sm font-normal text-soft truncate">{tab.about}</span></div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden lg:inline-flex chip bg-amber-100 text-amber-900">Prototype</span>
            {simulateButton(sim.running ? "btn-secondary" : "btn-primary")}
          </div>
        </div>
        {sim.running && (
          <div className="px-4 sm:px-6 py-2 bg-brand-tint border-t border-brand-line text-sm flex flex-wrap items-center gap-x-4 gap-y-1" role="status" data-testid="simulation-progress">
            <span className="font-medium">Simulation running: {sim.created} of {sim.total} sample incidents created</span>
            <span className="h-1.5 w-32 rounded-full bg-white overflow-hidden" aria-hidden="true">
              <span className="block h-full bg-brand transition-all" style={{ width: `${(sim.created / (sim.total || 1)) * 100}%` }} />
            </span>
            {activeTab !== "dashboard" && <button onClick={() => setActiveTab("dashboard")} className="link">See them on the dashboard</button>}
          </div>
        )}
      </header>

      <main className="max-w-[1600px] mx-auto p-4 sm:px-6 sm:py-4">

        {/* ═══════════ ANALYZE TAB ═══════════ */}
        {activeTab === "analyze" && (
          <div className={ticketOpen ? "grid grid-cols-1 lg:grid-cols-12 gap-4 items-start" : "space-y-3"}>
            {/* Once there is an answer the ticket folds to one line, so the answer gets the full width */}
            {!ticketOpen && (
              <div className="panel px-4 py-2 flex items-center gap-3 text-sm" data-testid="ticket-bar">
                <p className="truncate min-w-0 flex-1"><Ticket size={16} weight="fill" className="inline -mt-0.5 mr-1.5 text-brand" /><b className="font-semibold">Ticket</b> <span className="text-soft">{ticketText.replace(/\s+/g, " ")}</span></p>
                <button onClick={() => setTicketOpen(true)} disabled={isAnalyzing} className="btn-secondary btn-small" data-testid="edit-ticket">Edit ticket</button>
                <button onClick={newTicket} disabled={isAnalyzing} className="btn-secondary btn-small" data-testid="new-ticket">New ticket</button>
              </div>
            )}
            <div className="lg:col-span-5 xl:col-span-4 min-w-0" hidden={!ticketOpen}>
              <Card title={<label htmlFor="ticket">Incident ticket</label>} icon={Ticket} tone="blue" action={<span className="text-xs text-soft">{ticketText.length.toLocaleString()} characters</span>}>
                <textarea id="ticket" data-testid="ticket-textarea" className="field h-40 xl:h-44 font-mono text-[13px] leading-relaxed resize-y"
                  placeholder="Paste the ticket here: what happened, when it started, who is affected and any error messages."
                  value={ticketText} onChange={(e) => setTicketText(e.target.value)} disabled={isAnalyzing} />
                <p className="text-xs text-soft mt-3 mb-1.5">Or try a sample ticket</p>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_TICKETS.map((s, i) => (
                    <button key={i} onClick={() => { setTicketText(s.ticket); setResult(null); }} disabled={isAnalyzing}
                      className="btn btn-small bg-brand-tint text-brand-dark border border-brand-line hover:border-brand" data-testid={`sample-ticket-${i}`}><Clipboard size={13} /> {s.title}</button>
                  ))}
                </div>
                <ExtraInputs value={extras} onChange={setExtras} disabled={isAnalyzing} />
                <ImportPastIncidents url={`${API}/past-incidents`} disabled={isAnalyzing} />
                <button data-testid="analyze-button" onClick={handleAnalyze} disabled={isAnalyzing || !ticketText.trim()} className="btn-primary w-full mt-4 py-3">
                  {isAnalyzing ? "Analyzing..." : "Analyze ticket"}
                </button>
              </Card>
            </div>

            <div className="lg:col-span-7 xl:col-span-8 min-w-0">
              {isAnalyzing ? (
                <div className="panel"><Loading>{loadingText || "Reading the ticket..."}</Loading></div>
              ) : result ? (
                <div className="panel overflow-hidden"><IncidentView key={result.id} incident={result} exportTestId="export-pdf-analyze" {...viewProps} /></div>
              ) : (
                <div className="panel">
                  <Empty icon={ClipboardText} title="No ticket analyzed yet">Paste a ticket or pick a sample, then choose Analyze ticket.</Empty>
                  <ul className="grid sm:grid-cols-3 border-t border-line divide-y sm:divide-y-0 sm:divide-x divide-line text-sm">
                    {[["Causes you can check", "Each possible cause links to the ticket line, alert or runbook behind it.", MagnifyingGlass, "blue"],
                      ["A person decides", "You confirm or reject causes. The app never changes or restarts a system.", UserCheck, "teal"],
                      ["Ready for the write-up", "Draft updates and a post-incident report, with the gaps marked.", FileText, "violet"]].map(([title, text, icon, tone]) => (
                      <li key={title} className="p-5"><p className="font-semibold flex items-center gap-2.5"><IconTile icon={icon} tone={tone} />{title}</p><p className="text-soft mt-1.5">{text}</p></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════ DASHBOARD TAB ═══════════ */}
        {activeTab === "dashboard" && !dashboard && (
          <div className="panel">
            {dashboardError ? (
              <Empty icon={WarningCircle} title="The dashboard couldn't load" action={<button onClick={fetchDashboard} className="btn-secondary"><ArrowClockwise size={16} /> Try again</button>}>
                The service didn&apos;t answer. The page keeps trying by itself.
              </Empty>
            ) : <Loading>Loading the dashboard...</Loading>}
          </div>
        )}
        {activeTab === "dashboard" && dashboard && (
          <div className="space-y-4 sm:space-y-6" data-testid="dashboard-tab">
            {dashboardError && <p className="notice">The service isn&apos;t answering, so these figures may be out of date.</p>}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              {[
                { icon: ChartBar, label: "Total incidents", value: dashboard.total_incidents, note: `${dashboard.resolved_incidents} resolved` },
                { icon: Timer, label: "Active", value: dashboard.active_incidents, note: `${dashboard.status_breakdown.IN_PROGRESS} in progress` },
                { icon: WarningCircle, label: "SLA breached", value: `${dashboard.breach_percentage}%`, note: `${dashboard.breached_incidents} of ${dashboard.total_incidents} incidents`, alert: dashboard.breached_incidents > 0 },
                { icon: Clock, label: "Average time to resolve", value: dashboard.resolved_incidents ? formatTime(dashboard.avg_resolution_minutes) : "--", note: dashboard.resolved_incidents ? `From ${dashboard.resolved_incidents} resolved` : "Nothing resolved yet" },
              ].map(({ icon: Icon, label, value, note, alert }) => (
                <div key={label} className="panel p-4 sm:p-5">
                  <div className="flex items-center gap-2 text-soft text-sm"><Icon size={18} className="shrink-0" />{label}</div>
                  <p className={`text-2xl sm:text-3xl font-semibold mt-2 ${alert ? "text-red-700" : ""}`}>{value}</p>
                  <p className="text-xs text-soft mt-1">{note}</p>
                </div>
              ))}
            </div>

            <div className="panel overflow-hidden">
              <div className="flex justify-between items-center px-4 sm:px-5 py-4">
                <h3 className="text-sm font-semibold">Recent incidents</h3>
                <button onClick={fetchDashboard} className="link text-sm"><ArrowClockwise size={14} /> Refresh</button>
              </div>
              {incidents.length === 0 ? (
                <div className="border-t border-line">
                  {sim.running ? <Loading>Creating the first sample incident...</Loading> : (
                    <Empty icon={SquaresFour} title="No incidents yet" action={<button onClick={() => setActiveTab("analyze")} className="btn-secondary">Analyze a ticket</button>}>
                      Analyze a ticket, or choose Start simulation at the top to fill this page with sample incidents.
                    </Empty>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="table-head">
                      <tr>{["Summary", "Priority", "Status", "SLA", "Actions"].map((h) => <th key={h} className="px-4 sm:px-5 py-2.5 font-semibold">{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {incidents.map((inc) => (
                        <tr key={inc.id} className="hover:bg-canvas/60">
                          <td className="px-4 sm:px-5 py-3 min-w-[240px] xl:max-w-lg">
                            <button onClick={() => openIncident(inc)} className="text-left font-medium hover:text-brand hover:underline line-clamp-2">{inc.summary}</button>
                          </td>
                          <td className="px-4 sm:px-5 py-3"><PriorityBadge priority={inc.priority} /></td>
                          <td className="px-4 sm:px-5 py-3"><StatusBadge status={inc.status} /></td>
                          <td className={`px-4 sm:px-5 py-3 whitespace-nowrap font-medium ${getSLAColor(inc)}`}>{slaText(inc)}</td>
                          <td className="px-4 sm:px-5 py-3">
                            <div className="flex gap-2">
                              {inc.status === "OPEN" && <button onClick={() => updateIncidentStatus(inc.id, "IN_PROGRESS")} className="btn-secondary btn-small">Start work</button>}
                              {inc.status !== "RESOLVED" && <button onClick={() => updateIncidentStatus(inc.id, "RESOLVED")} className="btn-secondary btn-small">Resolve</button>}
                              <button onClick={() => exportIncidentPDF(inc)} className="btn-secondary btn-small" aria-label="Export PDF" title="Export PDF"><FilePdf size={14} /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {dashboard.total_incidents > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Breakdown title="By priority" total={dashboard.total_incidents} rows={[["P1 Critical", "P1"], ["P2 High", "P2"], ["P3 Minor", "P3"]].map(([label, key]) => ({ label, value: dashboard.priority_breakdown[key], color: PRIORITY_COLORS[key] }))} />
                <Breakdown title="By status" total={dashboard.total_incidents} rows={[["Open", "OPEN"], ["In progress", "IN_PROGRESS"], ["Resolved", "RESOLVED"]].map(([label, key]) => ({ label, value: dashboard.status_breakdown[key], color: STATUS_COLORS[key] }))} />
              </div>
            )}
          </div>
        )}

        {/* ═══════════ HISTORY TAB ═══════════ */}
        {activeTab === "history" && (
          <div className="space-y-4" data-testid="history-tab">
            <Card>
              <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <label className="text-xs font-medium text-soft col-span-2 lg:col-span-1">Search
                  <input data-testid="history-search" type="text" placeholder="Words in the summary" className="field h-10 mt-1" value={historyFilter.search}
                    onChange={(e) => setHistoryFilter({ ...historyFilter, search: e.target.value })} />
                </label>
                <label className="text-xs font-medium text-soft">Priority
                  <select data-testid="history-priority-filter" className="field h-10 mt-1" value={historyFilter.priority}
                    onChange={(e) => setHistoryFilter({ ...historyFilter, priority: e.target.value })}>
                    <option value="">All</option><option value="P1">P1 Critical</option><option value="P2">P2 High</option><option value="P3">P3 Minor</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-soft">Status
                  <select data-testid="history-status-filter" className="field h-10 mt-1" value={historyFilter.status}
                    onChange={(e) => setHistoryFilter({ ...historyFilter, status: e.target.value })}>
                    <option value="">All</option><option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option><option value="RESOLVED">Resolved</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-soft min-w-0">From
                  <input data-testid="history-date-from" type="date" className="field h-10 mt-1" value={historyFilter.date_from}
                    onChange={(e) => setHistoryFilter({ ...historyFilter, date_from: e.target.value })} />
                </label>
                <label className="text-xs font-medium text-soft min-w-0">To
                  <input data-testid="history-date-to" type="date" className="field h-10 mt-1" value={historyFilter.date_to}
                    onChange={(e) => setHistoryFilter({ ...historyFilter, date_to: e.target.value })} />
                </label>
                <button data-testid="history-apply-filters" onClick={() => fetchHistory(1)} className="btn-primary h-10 col-span-2 lg:col-span-1"><MagnifyingGlass size={16} /> Search</button>
              </div>
            </Card>

            <div className="panel overflow-hidden">
              <div className="flex items-center gap-2 px-4 sm:px-5 py-4">
                <h3 className="text-sm font-semibold">Analyzed incidents</h3>
                <span className="chip bg-brand-tint text-brand-dark">{historyData.total}</span>
              </div>

              {historyLoading && historyData.items.length === 0 ? <Loading>Loading incidents...</Loading> : historyData.items.length === 0 ? (
                <div className="border-t border-line"><Empty icon={ClockCounterClockwise} title="No incidents found">Change the filters, or analyze a ticket first.</Empty></div>
              ) : (
                <div className={`overflow-x-auto ${historyLoading ? "opacity-60" : ""}`}>
                  <table className="w-full text-sm">
                    <thead className="table-head">
                      <tr>{["Date", "Summary", "Priority", "Status", "Evidence", "SLA", "Export"].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {historyData.items.map((inc) => (
                        <tr key={inc.id} className="hover:bg-canvas/60">
                          <td className="px-4 py-3 text-soft whitespace-nowrap">{formatDate(inc.created_at)}</td>
                          <td className="px-4 py-3 min-w-[240px] xl:max-w-md">
                            <button onClick={() => openIncident(inc)} className="text-left font-medium hover:text-brand hover:underline line-clamp-2">{inc.summary}</button>
                          </td>
                          <td className="px-4 py-3"><PriorityBadge priority={inc.priority} /></td>
                          <td className="px-4 py-3"><StatusBadge status={inc.status} /></td>
                          <td className="px-4 py-3">{inc.evidence_level && <EvidenceLevel level={inc.evidence_level} />}</td>
                          <td className={`px-4 py-3 whitespace-nowrap font-medium ${getSLAColor(inc)}`}>{slaText(inc)}</td>
                          <td className="px-4 py-3">
                            <button onClick={() => exportIncidentPDF(inc)} className="btn-secondary btn-small" data-testid={`pdf-export-${inc.id}`}><FilePdf size={14} /> PDF</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {historyData.pages > 1 && (
                <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-t border-line">
                  <span className="text-sm text-soft">Page {historyData.page} of {historyData.pages}</span>
                  <div className="flex gap-2">
                    <button data-testid="history-prev-page" onClick={() => fetchHistory(historyPage - 1)} disabled={historyPage <= 1} className="btn-secondary btn-small"><CaretLeft size={12} /> Previous</button>
                    <button data-testid="history-next-page" onClick={() => fetchHistory(historyPage + 1)} disabled={historyPage >= historyData.pages} className="btn-secondary btn-small">Next <CaretRight size={12} /></button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════ MONITORING TAB ═══════════ */}
        {activeTab === "monitoring" && <MonitoringDashboard />}

        {/* ═══════════ TRENDS TAB ═══════════ */}
        {activeTab === "trends" && (
          <div className="space-y-4" data-testid="trends-tab">
            {trendsLoading && !trends ? (
              <div className="panel"><Loading>Loading trends...</Loading></div>
            ) : !trends || trends.total_incidents === 0 ? (
              <div className="panel"><Empty icon={TrendUp} title="No trends yet">Analyze some tickets, or choose Start simulation at the top to create sample incidents.</Empty></div>
            ) : (
              <>
                <div className="flex items-center justify-between text-sm">
                  <p className="text-soft">Based on {trends.total_incidents} {trends.total_incidents === 1 ? "incident" : "incidents"} in this session</p>
                  <button onClick={fetchTrends} className="link"><ArrowClockwise size={14} /> Refresh</button>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <Card title="Incidents per day, by priority">
                    <TrendChart data={trends.priority_trend} legend>
                      {["P1", "P2", "P3"].map((p) => <Bar key={p} dataKey={p} stackId="1" fill={PRIORITY_COLORS[p]} stroke="#fff" strokeWidth={2} maxBarSize={48} isAnimationActive={false} />)}
                    </TrendChart>
                  </Card>
                  <Card title="Average time to resolve, in minutes">
                    {trends.mttr_trend.length > 0 ? (
                      <TrendChart data={trends.mttr_trend} decimals>
                        <Bar dataKey="mttr" name="Minutes" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
                      </TrendChart>
                    ) : <div className="h-[240px] flex items-center justify-center text-soft text-sm">Nothing resolved yet</div>}
                  </Card>
                </div>
                {trends.recurring_patterns.length > 0
                  ? <Breakdown title="Words that keep coming back in summaries" total={trends.total_incidents} rows={trends.recurring_patterns.map((p) => ({ label: ["sip", "cpu", "dns"].includes(p.pattern) ? p.pattern.toUpperCase() : p.pattern[0].toUpperCase() + p.pattern.slice(1), value: p.count, color: BRAND }))} />
                  : <Card title="Words that keep coming back in summaries"><p className="text-sm text-soft">No repeats found yet.</p></Card>}
              </>
            )}
          </div>
        )}
      </main>

      {/* ═══════════ INCIDENT SIDE PANEL ═══════════ */}
      {selectedIncident && (
        <div className="fixed inset-0 bg-ink/50 z-50 flex justify-end" data-testid="incident-detail-modal" role="dialog" aria-modal="true" aria-labelledby="incident-title"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !editMode) closeIncident(); }}>
          <div className="bg-white w-full max-w-3xl h-full overflow-y-auto animate-in slide-in-from-right duration-200">
            <div className="flex justify-between items-center px-4 sm:px-5 py-3 border-b border-line sticky top-0 bg-white z-10">
              <h2 id="incident-title" className="font-semibold">Incident details</h2>
              <div className="flex items-center gap-2">
                {!editMode && <button onClick={() => setEditMode(true)} className="btn-secondary btn-small">Edit</button>}
                <button data-testid="close-modal" aria-label="Close" autoFocus onClick={closeIncident} className="p-1.5 rounded-lg hover:bg-canvas"><X size={20} /></button>
              </div>
            </div>
            {editMode ? (
              <div className="p-4 sm:p-5 space-y-4">
                {[["Summary", "summary", "h-24"], ["Root cause", "root_cause", "h-24"], ["Resolution steps", "resolution_steps", "h-48"]].map(([label, key, height]) => (
                  <label key={key} className="block text-sm font-semibold">{label}
                    <textarea className={`field mt-1 font-normal ${height}`} defaultValue={selectedIncident[key]} onChange={(e) => setEditData({ ...editData, [key]: e.target.value })} />
                  </label>
                ))}
                <div className="flex gap-2">
                  <button onClick={saveIncidentEdit} className="btn-primary">Save changes</button>
                  <button onClick={() => { setEditMode(false); setEditData({}); }} className="btn-secondary">Cancel</button>
                </div>
              </div>
            ) : <IncidentView key={selectedIncident.id} incident={selectedIncident} exportTestId="modal-export-pdf" {...viewProps} />}
          </div>
        </div>
      )}

      <footer className="px-4 sm:px-6 py-5 text-xs text-soft flex flex-wrap gap-x-6 gap-y-1 justify-between">
        <span>Prototype. Do not enter personal or confidential data.</span>
        <span>AI model on Groq, runbook search and SLA tracking</span>
      </footer>
    </div>
  );
}

export default App;
