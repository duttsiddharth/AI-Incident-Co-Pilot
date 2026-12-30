import { useState, useEffect, useCallback } from "react";
import MonitoringDashboard from './components/ui/MonitoringDashboard';
import EvidencePanel, { EvidenceLevel, editedCause, editedSteps, levelLabel, levelNote } from "./components/incident/EvidencePanel";
import ExtraInputs, { EMPTY_EXTRAS } from "./components/incident/ExtraInputs";
import { PostIncidentReport, Updates } from "./components/incident/Closeout";
import PastIncidents, { ImportPastIncidents, ORIGINS } from "./components/incident/PastIncidents";
import Timeline, { SampleNote, changeTiming, showTime } from "./components/incident/Timeline";
import "./App.css";
import axios from "axios";
import { 
  Warning, 
  Copy, 
  Lightning, 
  Cpu,
  Clipboard,
  ArrowRight,
  User,
  ChartPie,
  Clock,
  Play,
  Stop,
  ArrowClockwise,
  X,
  Timer,
  TrendUp,
  FilePdf,
  MagnifyingGlass,
  Funnel,
  CaretLeft,
  CaretRight,
  ClockCounterClockwise,
  ChartLine
} from "@phosphor-icons/react";
import { Toaster, toast } from "sonner";
import { 
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, 
  ResponsiveContainer, Legend, LineChart, Line, AreaChart, Area, CartesianGrid 
} from "recharts";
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

const PRIORITY_COLORS = { P1: "#E63946", P2: "#F59E0B", P3: "#2563EB" };
const STATUS_COLORS = { OPEN: "#E63946", IN_PROGRESS: "#F59E0B", RESOLVED: "#10B981" };

// ── Shared badge components ──
const PriorityBadge = ({ priority }) => {
  const classes = {
    P1: "bg-red-100 text-red-700 border-red-200",
    P2: "bg-amber-100 text-amber-700 border-amber-200",
    P3: "bg-blue-100 text-blue-700 border-blue-200"
  };
  const icons = { P1: <Lightning weight="fill" size={12} />, P2: <Warning weight="fill" size={12} />, P3: <Cpu size={12} /> };
  return (
    <span data-testid={`priority-badge-${priority}`} className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold border ${classes[priority]}`}>
      {icons[priority]} {priority}
    </span>
  );
};

const StatusBadge = ({ status }) => {
  const classes = { OPEN: "bg-red-100 text-red-700", IN_PROGRESS: "bg-amber-100 text-amber-700", RESOLVED: "bg-green-100 text-green-700" };
  return <span data-testid={`status-badge-${status}`} className={`px-2 py-0.5 text-xs font-bold ${classes[status]}`}>{status}</span>;
};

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
  const { doc, addSection } = startPDF(report.title);
  if (report.sample_data) addSection("NOTE", "This report uses made-up sample alerts or changes, not data from a real system.");
  if (report.gaps.length) addSection("STILL MISSING", report.gaps.map((g) => `- ${g}`).join("\n"));
  report.sections.forEach((s) => addSection(s.heading.toUpperCase(), s.text));
  doc.save(`post-incident-report-${id.slice(0, 8)}.pdf`);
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

const getSLAColor = (remaining, breached) => {
  if (breached) return "text-red-500";
  if (remaining < 30) return "text-red-500";
  if (remaining < 60) return "text-amber-500";
  return "text-green-500";
};

const formatDate = (iso) => {
  if (!iso) return "--";
  try {
    return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return iso; }
};


function App() {
  const [activeTab, setActiveTab] = useState("analyze");
  const [ticketText, setTicketText] = useState("");
  const [extras, setExtras] = useState(EMPTY_EXTRAS);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState(null);
  const [loadingText, setLoadingText] = useState("");
  
  // Dashboard state
  const [dashboard, setDashboard] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [simulationRunning, setSimulationRunning] = useState(false);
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
      const [dashRes, incRes, simRes] = await Promise.all([
        axios.get(`${API}/sla-dashboard`),
        axios.get(`${API}/incidents?limit=20`),
        axios.get(`${API}/simulate/status`)
      ]);
      setDashboard(dashRes.data);
      setIncidents(incRes.data);
      setSimulationRunning(simRes.data.running);
    } catch (error) {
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
      const texts = ["ANALYZING...", "QUERYING RAG...", "COMPUTING...", "GENERATING..."];
      let i = 0;
      const interval = setInterval(() => { setLoadingText(texts[i % texts.length]); i++; }, 1500);
      return () => clearInterval(interval);
    }
  }, [isAnalyzing]);

  // ── Actions ──
  const handleAnalyze = async () => {
    if (!ticketText.trim()) { toast.error("Please enter a ticket"); return; }
    setIsAnalyzing(true);
    setResult(null);
    try {
      const response = await axios.post(`${API}/analyze`, { ticket: ticketText, ...extras });
      setResult(response.data);
      toast.success("Analysis complete");
    } catch (error) {
      toast.error(typeof error.response?.data?.detail === "string" ? error.response.data.detail : "Analysis failed");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const toggleSimulation = async () => {
    try {
      if (simulationRunning) {
        await axios.post(`${API}/simulate/stop`);
        toast.info("Simulation stopped");
      } else {
        await axios.post(`${API}/simulate/start`);
        toast.success("Simulation started - it stops by itself after a few incidents");
      }
      setSimulationRunning(!simulationRunning);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Simulation toggle failed");
    }
  };

  const updateIncidentStatus = async (id, status) => {
    try {
      const { data } = await axios.patch(`${API}/incidents/${id}`, { status });
      toast.success(`Incident ${status.toLowerCase()}`);
      fetchDashboard();
      if (selectedIncident?.id === id) setSelectedIncident(data);
    } catch (error) {
      toast.error("Update failed");
    }
  };

  // A person's decision on a possible cause
  const judgeCause = async (id, hypothesis_id, hypothesis_status) => {
    try {
      const { data } = await axios.patch(`${API}/incidents/${id}`, { hypothesis_id, hypothesis_status });
      setResult((r) => (r?.id === id ? data : r));
      setSelectedIncident((i) => (i?.id === id ? data : i));
    } catch (error) {
      toast.error(error.response?.data?.detail || "Update failed");
    }
  };

  const saveIncidentEdit = async () => {
    try {
      await axios.patch(`${API}/incidents/${selectedIncident.id}`, editData);
      toast.success("Incident updated");
      setEditMode(false);
      fetchDashboard();
    } catch (error) {
      toast.error("Save failed");
    }
  };

  const copyToClipboard = (text) => { navigator.clipboard.writeText(text); toast.success("Copied to clipboard"); };

  // ── Tab config ──
 const tabs = [
  { id: "analyze", label: "ANALYZE" },
  { id: "dashboard", label: "DASHBOARD" },
  { id: "history", label: "HISTORY" },
  { id: "trends", label: "TRENDS" },
  { id: "monitoring", label: "MONITORING" }

  ];

  return (
    <div className="min-h-screen bg-[#F8F9FA]">
      <Toaster position="top-right" richColors />
      
      {/* Header */}
      <header className="border-b border-black/10 bg-white sticky top-0 z-50">
        <div className="max-w-[1800px] mx-auto px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-black flex items-center justify-center">
                <Cpu className="text-white" size={24} weight="bold" />
              </div>
              <div>
                <h1 className="font-heading text-xl font-black tracking-tighter">AI INCIDENT CO-PILOT</h1>
                <p className="text-xs font-mono text-gray-400">PROTOTYPE</p>
              </div>
            </div>
            
            <div className="order-last xl:order-none w-full xl:w-auto flex flex-wrap gap-1" data-testid="nav-tabs">
              {tabs.map(t => (
                <button
                  key={t.id}
                  data-testid={`tab-${t.id}`}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold transition-all ${activeTab === t.id ? "bg-black text-white" : "bg-gray-100 hover:bg-gray-200"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              data-testid="simulation-toggle"
              onClick={toggleSimulation}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-bold transition-all ${simulationRunning ? "bg-red-500 text-white" : "bg-green-500 text-white"}`}
            >
              {simulationRunning ? <Stop weight="fill" size={16} /> : <Play weight="fill" size={16} />}
              {simulationRunning ? "STOP SIM" : "START SIM"}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1800px] mx-auto p-4">
        
        {/* ═══════════ ANALYZE TAB ═══════════ */}
        {activeTab === "analyze" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-white border border-black/10 p-4">
                <div className="flex justify-between mb-2">
                  <span className="text-xs font-mono text-gray-400">INCIDENT TICKET</span>
                  <span className="text-xs font-mono text-gray-400">{ticketText.length} chars</span>
                </div>
                <textarea
                  data-testid="ticket-textarea"
                  className="w-full h-64 p-3 border border-black/20 font-mono text-sm resize-none focus:border-black focus:ring-1 focus:ring-black outline-none"
                  placeholder="Paste incident ticket here..."
                  value={ticketText}
                  onChange={(e) => setTicketText(e.target.value)}
                  disabled={isAnalyzing}
                />
                <ExtraInputs value={extras} onChange={setExtras} disabled={isAnalyzing} />
                <ImportPastIncidents url={`${API}/past-incidents`} disabled={isAnalyzing} />
                <button
                  data-testid="analyze-button"
                  onClick={handleAnalyze}
                  disabled={isAnalyzing || !ticketText.trim()}
                  className="w-full mt-3 bg-black text-white py-3 font-bold disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isAnalyzing ? loadingText : <><ArrowRight weight="bold" /> ANALYZE</>}
                </button>
              </div>
              
              <div className="bg-white border border-black/10 p-4">
                <span className="text-xs font-mono text-gray-400 block mb-3">SAMPLE TICKETS</span>
                {SAMPLE_TICKETS.map((s, i) => (
                  <button key={i} onClick={() => { setTicketText(s.ticket); setResult(null); }}
                    className="w-full text-left px-3 py-2 mb-2 border border-black/10 hover:border-black text-sm flex items-center gap-2"
                    data-testid={`sample-ticket-${i}`}
                  >
                    <Clipboard size={14} /> {s.title}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              {isAnalyzing ? (
                <div className="bg-white border-2 border-black/20 p-12 flex flex-col items-center animate-pulse">
                  <Cpu size={48} className="mb-4" />
                  <p className="font-mono">{loadingText}</p>
                </div>
              ) : result ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-white border border-black/10 p-4">
                      <span className="text-xs font-mono text-gray-400 block mb-2">PRIORITY</span>
                      <PriorityBadge priority={result.priority} />
                      <p className="text-xs mt-2 text-gray-500">SLA: {result.sla_target_minutes} min</p>
                    </div>
                    <div className="bg-white border border-black/10 p-4">
                      <span className="text-xs font-mono text-gray-400 block mb-2">EVIDENCE FOR THE LIKELIEST CAUSE</span>
                      <EvidenceLevel level={result.evidence_level} />
                      <p className="text-xs mt-2 text-gray-500">{levelNote(result.evidence_level)}</p>
                      {result.needs_human_review && <p className="text-xs mt-2 text-amber-600 font-bold">NEEDS HUMAN REVIEW</p>}
                    </div>
                  </div>

                  <SampleNote incident={result} />

                  {result.key_signals?.length > 0 && (
                    <div className="bg-white border border-black/10 p-4">
                      <span className="text-xs font-mono text-gray-400 block mb-2">KEY SIGNALS DETECTED</span>
                      <div className="flex flex-wrap gap-2">
                        {result.key_signals.map((signal, i) => (
                          <span key={i} className="px-2 py-1 bg-gray-100 text-xs font-mono">{signal}</span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bg-white border border-black/10 p-4">
                    <span className="text-xs font-mono text-gray-400 block mb-2">SUMMARY</span>
                    <p>{result.summary}</p>
                  </div>

                  <EvidencePanel incident={result} onCopy={copyToClipboard} onJudge={(cause, status) => judgeCause(result.id, cause, status)} />
                  <PastIncidents items={result.similar_incidents} />
                  <Timeline incident={result} />
                  <Updates url={`${API}/incidents`} incident={result} onChange={setResult} onCopy={copyToClipboard} />
                  <PostIncidentReport url={`${API}/incidents`} incident={result} onChange={setResult} onExport={(report) => exportReportPDF(report, result.id)} />

                  {result.priority === "P1" && result.bridge_update !== "N/A" && (
                    <div className="bg-black text-white p-4">
                      <div className="flex justify-between mb-2">
                        <span className="text-xs font-mono text-gray-400">P1 BRIDGE COMMUNICATION</span>
                        <button onClick={() => copyToClipboard(result.bridge_update)} className="text-xs text-blue-400 flex items-center gap-1">
                          <Copy size={12} /> Copy
                        </button>
                      </div>
                      <p className="font-mono text-sm whitespace-pre-wrap">{result.bridge_update}</p>
                    </div>
                  )}

                  {/* Export PDF button */}
                  <button
                    data-testid="export-pdf-analyze"
                    onClick={() => exportIncidentPDF(result)}
                    className="flex items-center gap-2 px-4 py-2 bg-gray-900 text-white text-sm font-bold hover:bg-black transition-colors"
                  >
                    <FilePdf size={16} weight="fill" /> EXPORT PDF
                  </button>
                </>
              ) : (
                <div className="bg-white border-2 border-dashed border-black/20 p-12 flex flex-col items-center text-gray-400">
                  <User size={48} className="mb-4" />
                  <p className="font-bold">Ready to Analyze</p>
                  <p className="text-sm">Paste a ticket or select a sample</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════ DASHBOARD TAB ═══════════ */}
        {activeTab === "dashboard" && dashboard && (
          <div className="space-y-6" data-testid="dashboard-tab">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { icon: <ChartPie size={16} />, label: "TOTAL INCIDENTS", value: dashboard.total_incidents, color: "" },
                { icon: <Timer size={16} />, label: "ACTIVE", value: dashboard.active_incidents, color: "text-amber-500" },
                { icon: <Warning size={16} />, label: "SLA BREACHED", value: `${dashboard.breach_percentage}%`, color: "text-red-500" },
                { icon: <Clock size={16} />, label: "AVG RESOLUTION", value: formatTime(dashboard.avg_resolution_minutes), color: "" }
              ].map((kpi, i) => (
                <div key={i} className="bg-white border border-black/10 p-4">
                  <div className="flex items-center gap-2 text-gray-400 mb-1">{kpi.icon}<span className="text-xs font-mono">{kpi.label}</span></div>
                  <p className={`text-3xl font-black ${kpi.color}`}>{kpi.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-black/10 p-4">
                <span className="text-xs font-mono text-gray-400 block mb-4">PRIORITY DISTRIBUTION</span>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie data={[
                      { name: "P1", value: dashboard.priority_breakdown.P1 },
                      { name: "P2", value: dashboard.priority_breakdown.P2 },
                      { name: "P3", value: dashboard.priority_breakdown.P3 }
                    ]} cx="50%" cy="50%" innerRadius={40} outerRadius={80} dataKey="value"
                      label={({ name, value }) => `${name}: ${value}`}>
                      <Cell fill={PRIORITY_COLORS.P1} /><Cell fill={PRIORITY_COLORS.P2} /><Cell fill={PRIORITY_COLORS.P3} />
                    </Pie>
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="bg-white border border-black/10 p-4">
                <span className="text-xs font-mono text-gray-400 block mb-4">STATUS BREAKDOWN</span>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={[
                    { name: "OPEN", value: dashboard.status_breakdown.OPEN, fill: STATUS_COLORS.OPEN },
                    { name: "IN_PROGRESS", value: dashboard.status_breakdown.IN_PROGRESS, fill: STATUS_COLORS.IN_PROGRESS },
                    { name: "RESOLVED", value: dashboard.status_breakdown.RESOLVED, fill: STATUS_COLORS.RESOLVED }
                  ]}>
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} /><YAxis /><Tooltip />
                    <Bar dataKey="value" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-black/10">
              <div className="flex justify-between items-center p-4 border-b border-black/10">
                <span className="text-xs font-mono text-gray-400">RECENT INCIDENTS</span>
                <button onClick={fetchDashboard} className="text-xs flex items-center gap-1 text-blue-600"><ArrowClockwise size={12} /> Refresh</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs font-mono text-gray-500">
                    <tr>
                      <th className="p-3 text-left">SUMMARY</th>
                      <th className="p-3 text-left">PRIORITY</th>
                      <th className="p-3 text-left">STATUS</th>
                      <th className="p-3 text-left">SLA TIMER</th>
                      <th className="p-3 text-left">ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incidents.map((inc) => (
                      <tr key={inc.id} className="border-t border-black/5 hover:bg-gray-50">
                        <td className="p-3 max-w-xs truncate">
                          <button onClick={() => setSelectedIncident(inc)} className="text-left hover:underline">{inc.summary?.slice(0, 60)}...</button>
                        </td>
                        <td className="p-3"><PriorityBadge priority={inc.priority} /></td>
                        <td className="p-3"><StatusBadge status={inc.status} /></td>
                        <td className={`p-3 font-mono ${getSLAColor(inc.sla_remaining_minutes, inc.sla_breached)}`}>
                          {inc.sla_breached ? "BREACHED" : formatTime(inc.sla_remaining_minutes)}
                        </td>
                        <td className="p-3">
                          <div className="flex gap-1">
                            {inc.status === "OPEN" && (
                              <button onClick={() => updateIncidentStatus(inc.id, "IN_PROGRESS")} className="px-2 py-1 bg-amber-100 text-amber-700 text-xs">Start</button>
                            )}
                            {inc.status !== "RESOLVED" && (
                              <button onClick={() => updateIncidentStatus(inc.id, "RESOLVED")} className="px-2 py-1 bg-green-100 text-green-700 text-xs">Resolve</button>
                            )}
                            <button onClick={() => exportIncidentPDF(inc)} className="px-2 py-1 bg-gray-100 text-gray-600 text-xs" title="Export PDF"><FilePdf size={12} weight="fill" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════ HISTORY TAB ═══════════ */}
        {activeTab === "history" && (
          <div className="space-y-4" data-testid="history-tab">
            {/* Filters */}
            <div className="bg-white border border-black/10 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Funnel size={16} className="text-gray-400" />
                <span className="text-xs font-mono text-gray-400">FILTERS</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                <div className="relative">
                  <MagnifyingGlass size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
                  <input
                    data-testid="history-search"
                    type="text"
                    placeholder="Search summaries..."
                    className="w-full pl-8 pr-3 py-2 border border-black/15 text-sm focus:border-black outline-none"
                    value={historyFilter.search}
                    onChange={(e) => setHistoryFilter({ ...historyFilter, search: e.target.value })}
                  />
                </div>
                <select
                  data-testid="history-priority-filter"
                  className="border border-black/15 px-3 py-2 text-sm focus:border-black outline-none"
                  value={historyFilter.priority}
                  onChange={(e) => setHistoryFilter({ ...historyFilter, priority: e.target.value })}
                >
                  <option value="">All Priorities</option>
                  <option value="P1">P1 - Critical</option>
                  <option value="P2">P2 - High</option>
                  <option value="P3">P3 - Minor</option>
                </select>
                <select
                  data-testid="history-status-filter"
                  className="border border-black/15 px-3 py-2 text-sm focus:border-black outline-none"
                  value={historyFilter.status}
                  onChange={(e) => setHistoryFilter({ ...historyFilter, status: e.target.value })}
                >
                  <option value="">All Statuses</option>
                  <option value="OPEN">Open</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="RESOLVED">Resolved</option>
                </select>
                <input
                  data-testid="history-date-from"
                  type="date"
                  className="border border-black/15 px-3 py-2 text-sm focus:border-black outline-none"
                  value={historyFilter.date_from}
                  onChange={(e) => setHistoryFilter({ ...historyFilter, date_from: e.target.value })}
                />
                <input
                  data-testid="history-date-to"
                  type="date"
                  className="border border-black/15 px-3 py-2 text-sm focus:border-black outline-none"
                  value={historyFilter.date_to}
                  onChange={(e) => setHistoryFilter({ ...historyFilter, date_to: e.target.value })}
                />
                <button
                  data-testid="history-apply-filters"
                  onClick={() => fetchHistory(1)}
                  className="bg-black text-white text-sm font-bold px-4 py-2 flex items-center justify-center gap-2"
                >
                  <MagnifyingGlass size={14} /> SEARCH
                </button>
              </div>
            </div>

            {/* Results */}
            <div className="bg-white border border-black/10">
              <div className="flex justify-between items-center p-4 border-b border-black/10">
                <div className="flex items-center gap-3">
                  <ClockCounterClockwise size={16} className="text-gray-400" />
                  <span className="text-xs font-mono text-gray-400">ANALYSIS HISTORY</span>
                  <span className="text-xs font-mono bg-gray-100 px-2 py-0.5">{historyData.total} results</span>
                </div>
              </div>

              {historyLoading ? (
                <div className="p-12 text-center text-gray-400 animate-pulse"><Cpu size={32} className="mx-auto mb-2" />Loading...</div>
              ) : historyData.items.length === 0 ? (
                <div className="p-12 text-center text-gray-400">
                  <ClockCounterClockwise size={32} className="mx-auto mb-2" />
                  <p className="font-bold">No incidents found</p>
                  <p className="text-sm">Adjust your filters or analyze some tickets first</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs font-mono text-gray-500">
                      <tr>
                        <th className="p-3 text-left">DATE</th>
                        <th className="p-3 text-left">SUMMARY</th>
                        <th className="p-3 text-left">PRIORITY</th>
                        <th className="p-3 text-left">STATUS</th>
                        <th className="p-3 text-left">CONFIDENCE</th>
                        <th className="p-3 text-left">SLA</th>
                        <th className="p-3 text-left">ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyData.items.map((inc) => (
                        <tr key={inc.id} className="border-t border-black/5 hover:bg-gray-50">
                          <td className="p-3 text-xs font-mono text-gray-500 whitespace-nowrap">{formatDate(inc.created_at)}</td>
                          <td className="p-3 max-w-xs">
                            <button onClick={() => setSelectedIncident(inc)} className="text-left hover:underline truncate block max-w-[300px]">
                              {inc.summary?.slice(0, 80)}
                            </button>
                          </td>
                          <td className="p-3"><PriorityBadge priority={inc.priority} /></td>
                          <td className="p-3"><StatusBadge status={inc.status} /></td>
                          <td className="p-3">
                            {inc.evidence_level && <EvidenceLevel level={inc.evidence_level} />}
                          </td>
                          <td className={`p-3 font-mono text-xs ${getSLAColor(inc.sla_remaining_minutes, inc.sla_breached)}`}>
                            {inc.sla_breached ? "BREACHED" : formatTime(inc.sla_remaining_minutes)}
                          </td>
                          <td className="p-3">
                            <button onClick={() => exportIncidentPDF(inc)} className="px-2 py-1 bg-gray-100 text-gray-600 text-xs flex items-center gap-1 hover:bg-gray-200" data-testid={`pdf-export-${inc.id}`}>
                              <FilePdf size={12} weight="fill" /> PDF
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pagination */}
              {historyData.pages > 1 && (
                <div className="flex items-center justify-between p-4 border-t border-black/10">
                  <span className="text-xs font-mono text-gray-400">Page {historyData.page} of {historyData.pages}</span>
                  <div className="flex gap-2">
                    <button
                      data-testid="history-prev-page"
                      onClick={() => fetchHistory(historyPage - 1)}
                      disabled={historyPage <= 1}
                      className="px-3 py-1 border border-black/15 text-sm disabled:opacity-30 flex items-center gap-1 hover:bg-gray-50"
                    >
                      <CaretLeft size={12} /> Prev
                    </button>
                    <button
                      data-testid="history-next-page"
                      onClick={() => fetchHistory(historyPage + 1)}
                      disabled={historyPage >= historyData.pages}
                      className="px-3 py-1 border border-black/15 text-sm disabled:opacity-30 flex items-center gap-1 hover:bg-gray-50"
                    >
                      Next <CaretRight size={12} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════ TRENDS TAB ═══════════ */}
{/* ═══════════ MONITORING TAB ═══════════ */}
{activeTab === "monitoring" && (   <MonitoringDashboard />
)}
        {activeTab === "trends" && (
          <div className="space-y-6" data-testid="trends-tab">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ChartLine size={20} className="text-gray-500" />
                <span className="text-xs font-mono text-gray-400">TRENDS & ANALYTICS</span>
                {trends && <span className="text-xs font-mono bg-gray-100 px-2 py-0.5">{trends.total_incidents} total incidents</span>}
              </div>
              <button onClick={fetchTrends} className="text-xs flex items-center gap-1 text-blue-600"><ArrowClockwise size={12} /> Refresh</button>
            </div>

            {trendsLoading ? (
              <div className="bg-white border border-black/10 p-12 text-center text-gray-400 animate-pulse"><Cpu size={32} className="mx-auto mb-2" />Loading trends...</div>
            ) : !trends || trends.total_incidents === 0 ? (
              <div className="bg-white border-2 border-dashed border-black/20 p-12 text-center text-gray-400">
                <TrendUp size={48} className="mx-auto mb-4" />
                <p className="font-bold">No trend data yet</p>
                <p className="text-sm">Analyze some tickets or start the simulation to generate data</p>
              </div>
            ) : (
              <>
                {/* Volume Over Time */}
                <div className="bg-white border border-black/10 p-4">
                  <span className="text-xs font-mono text-gray-400 block mb-4">INCIDENT VOLUME OVER TIME</span>
                  <ResponsiveContainer width="100%" height={250}>
                    <AreaChart data={trends.volume_trend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Area type="monotone" dataKey="count" stroke="#111" fill="#111" fillOpacity={0.1} strokeWidth={2} name="Incidents" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* MTTR Trend */}
                  <div className="bg-white border border-black/10 p-4">
                    <span className="text-xs font-mono text-gray-400 block mb-4">MTTR (MEAN TIME TO RESOLUTION)</span>
                    {trends.mttr_trend.length > 0 ? (
                      <ResponsiveContainer width="100%" height={220}>
                        <BarChart data={trends.mttr_trend}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                          <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                          <YAxis unit="m" />
                          <Tooltip formatter={(v) => [`${v} min`, "MTTR"]} />
                          <Bar dataKey="mttr" fill="#2563EB" radius={[4, 4, 0, 0]} name="MTTR (min)" />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-[220px] flex items-center justify-center text-gray-400 text-sm">No resolved incidents yet</div>
                    )}
                  </div>

                  {/* Priority Trend */}
                  <div className="bg-white border border-black/10 p-4">
                    <span className="text-xs font-mono text-gray-400 block mb-4">PRIORITY DISTRIBUTION OVER TIME</span>
                    <ResponsiveContainer width="100%" height={220}>
                      <AreaChart data={trends.priority_trend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                        <YAxis allowDecimals={false} />
                        <Tooltip />
                        <Area type="monotone" dataKey="P1" stackId="1" stroke={PRIORITY_COLORS.P1} fill={PRIORITY_COLORS.P1} fillOpacity={0.6} />
                        <Area type="monotone" dataKey="P2" stackId="1" stroke={PRIORITY_COLORS.P2} fill={PRIORITY_COLORS.P2} fillOpacity={0.6} />
                        <Area type="monotone" dataKey="P3" stackId="1" stroke={PRIORITY_COLORS.P3} fill={PRIORITY_COLORS.P3} fillOpacity={0.6} />
                        <Legend />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Recurring Patterns */}
                <div className="bg-white border border-black/10 p-4">
                  <span className="text-xs font-mono text-gray-400 block mb-4">RECURRING ISSUE PATTERNS</span>
                  {trends.recurring_patterns.length > 0 ? (
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      {trends.recurring_patterns.map((p, i) => (
                        <div key={i} className="border border-black/10 p-3 text-center">
                          <p className="text-2xl font-black">{p.count}</p>
                          <p className="text-xs font-mono text-gray-500 uppercase mt-1">{p.pattern}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400">No recurring patterns detected yet</p>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* ═══════════ INCIDENT DETAIL MODAL ═══════════ */}
      {selectedIncident && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" data-testid="incident-detail-modal">
          <div className="bg-white w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white">
              <h2 className="font-bold">Incident Details</h2>
              <button data-testid="close-modal" onClick={() => { setSelectedIncident(null); setEditMode(false); }}><X size={20} /></button>
            </div>
            <div className="p-4 space-y-4">
              <div className="flex gap-2 flex-wrap">
                <PriorityBadge priority={selectedIncident.priority} />
                <StatusBadge status={selectedIncident.status} />
                {selectedIncident.evidence_level && <EvidenceLevel level={selectedIncident.evidence_level} />}
              </div>
              
              {editMode ? (
                <>
                  <div>
                    <label className="text-xs font-mono text-gray-400 block mb-1">SUMMARY</label>
                    <textarea className="w-full p-2 border text-sm" defaultValue={selectedIncident.summary}
                      onChange={(e) => setEditData({ ...editData, summary: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs font-mono text-gray-400 block mb-1">ROOT CAUSE</label>
                    <textarea className="w-full p-2 border text-sm" defaultValue={selectedIncident.root_cause}
                      onChange={(e) => setEditData({ ...editData, root_cause: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs font-mono text-gray-400 block mb-1">RESOLUTION STEPS</label>
                    <textarea className="w-full p-2 border text-sm h-32" defaultValue={selectedIncident.resolution_steps}
                      onChange={(e) => setEditData({ ...editData, resolution_steps: e.target.value })} />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={saveIncidentEdit} className="px-4 py-2 bg-black text-white text-sm">Save</button>
                    <button onClick={() => setEditMode(false)} className="px-4 py-2 border text-sm">Cancel</button>
                  </div>
                </>
              ) : (
                <>
                  <div><span className="text-xs font-mono text-gray-400 block mb-1">SUMMARY</span><p>{selectedIncident.summary}</p></div>
                  {selectedIncident.hypotheses?.length > 0 ? (
                    <EvidencePanel incident={selectedIncident} onCopy={copyToClipboard} onJudge={(cause, status) => judgeCause(selectedIncident.id, cause, status)} />
                  ) : (
                    <>
                      <div><span className="text-xs font-mono text-gray-400 block mb-1">ROOT CAUSE</span><p>{selectedIncident.root_cause}</p></div>
                      <div><span className="text-xs font-mono text-gray-400 block mb-1">RESOLUTION STEPS</span><p className="whitespace-pre-wrap">{selectedIncident.resolution_steps}</p></div>
                    </>
                  )}
                  <SampleNote incident={selectedIncident} />
                  <PastIncidents items={selectedIncident.similar_incidents} />
                  <Timeline incident={selectedIncident} />
                  <Updates url={`${API}/incidents`} incident={selectedIncident} onChange={setSelectedIncident} onCopy={copyToClipboard} />
                  <PostIncidentReport url={`${API}/incidents`} incident={selectedIncident} onChange={setSelectedIncident} onExport={(report) => exportReportPDF(report, selectedIncident.id)} />
                  {selectedIncident.key_signals?.length > 0 && (
                    <div>
                      <span className="text-xs font-mono text-gray-400 block mb-1">KEY SIGNALS</span>
                      <div className="flex flex-wrap gap-1">
                        {selectedIncident.key_signals.map((s, i) => <span key={i} className="px-2 py-0.5 bg-gray-100 text-xs">{s}</span>)}
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2 pt-4 border-t flex-wrap">
                    <button onClick={() => setEditMode(true)} className="px-4 py-2 border text-sm">Edit</button>
                    <button onClick={() => copyToClipboard(selectedIncident.resolution_steps)} className="px-4 py-2 border text-sm flex items-center gap-1"><Copy size={14} /> Copy Resolution</button>
                    <button data-testid="modal-export-pdf" onClick={() => exportIncidentPDF(selectedIncident)} className="px-4 py-2 border text-sm flex items-center gap-1"><FilePdf size={14} weight="fill" /> Export PDF</button>
                    {selectedIncident.status !== "RESOLVED" && (
                      <button onClick={() => updateIncidentStatus(selectedIncident.id, "RESOLVED")} className="px-4 py-2 bg-green-500 text-white text-sm">Resolve</button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-black/10 mt-12 py-4">
        <div className="max-w-[1800px] mx-auto px-4 flex flex-wrap gap-2 justify-between text-xs font-mono text-gray-500">
          <span>PROTOTYPE. DO NOT ENTER PERSONAL OR CONFIDENTIAL DATA</span>
          <span>LLM ON GROQ + RAG + SLA TRACKING</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
