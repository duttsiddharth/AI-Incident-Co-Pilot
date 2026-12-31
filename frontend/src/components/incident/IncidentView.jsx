import { useState } from "react";
import { ChatText, ClockCounterClockwise, Copy, FileText, FilePdf, ListChecks, MagnifyingGlass, Megaphone, Path, Phone, Pulse, Ticket, UserCheck } from "@phosphor-icons/react";
import { Card, PriorityBadge, Sections, StatusBadge } from "../kit";
import EvidencePanel, { EvidenceLevel, levelNote } from "./EvidencePanel";
import { PostIncidentReport, Updates } from "./Closeout";
import PastIncidents from "./PastIncidents";
import Timeline, { SampleNote } from "./Timeline";

/** One incident, shown the same way after an analysis and in the side panel */
export default function IncidentView({ incident, url, exportTestId, onChange, onCopy, onJudge, onStatus, onExport, onExportReport }) {
  const [section, setSection] = useState("causes");
  const bridge = incident.priority === "P1" && incident.bridge_update && incident.bridge_update !== "N/A";

  const causes = (
    <>
      {incident.hypotheses?.length > 0 || incident.facts?.length > 0 ? (
        <EvidencePanel incident={incident} onCopy={onCopy} onJudge={(cause, status) => onJudge(incident.id, cause, status)} />
      ) : (
        <>
          <Card title="Root cause" icon={MagnifyingGlass} tone="blue"><p className="text-sm whitespace-pre-wrap">{incident.root_cause}</p></Card>
          <Card title="Resolution steps" icon={ListChecks} tone="teal" action={<button type="button" onClick={() => onCopy(incident.resolution_steps)} className="link text-xs"><Copy size={12} /> Copy</button>}>
            <p className="text-sm whitespace-pre-wrap">{incident.resolution_steps}</p>
          </Card>
        </>
      )}
      {incident.key_signals?.length > 0 && (
        <Card title="Key signals" icon={Pulse} tone="indigo">
          <div className="flex flex-wrap gap-2">{incident.key_signals.map((s, i) => <span key={i} className="chip bg-indigo-50 border border-indigo-200 text-indigo-800 whitespace-normal">{s}</span>)}</div>
        </Card>
      )}
    </>
  );

  const sections = [
    { id: "causes", label: "Causes and steps", icon: MagnifyingGlass, tone: "blue", content: causes },
    { id: "timeline", label: "Timeline", icon: Path, tone: "violet", count: incident.timeline?.length, content: <Timeline incident={incident} /> },
    { id: "past", label: "Past incidents", icon: ClockCounterClockwise, tone: "teal", count: incident.similar_incidents?.length, content: <PastIncidents items={incident.similar_incidents} /> },
    { id: "updates", label: "Updates", icon: Megaphone, tone: "indigo", content: (
      <>
        {bridge && (
          <Card title="P1 bridge update" icon={Phone} tone="red" note="Written from the ticket, for the incident call" action={<button type="button" onClick={() => onCopy(incident.bridge_update)} className="link text-xs"><Copy size={12} /> Copy</button>}>
            <p className="text-sm whitespace-pre-wrap break-words rounded-lg bg-ink text-white p-4">{incident.bridge_update}</p>
          </Card>
        )}
        <Updates url={url} incident={incident} onChange={onChange} onCopy={onCopy} />
      </>
    ) },
    { id: "report", label: "Report", icon: FileText, tone: "blue", content: <PostIncidentReport url={url} incident={incident} onChange={onChange} onExport={(report) => onExportReport(report, incident.id)} /> },
    { id: "ticket", label: "Ticket", icon: ChatText, tone: "slate", content: <Card title="Original ticket" icon={Ticket} tone="slate"><p className="font-mono text-[13px] whitespace-pre-wrap break-words">{incident.ticket}</p></Card> },
  ].map((s) => ({ ...s, content: <div className="space-y-3 p-3 sm:p-4 bg-canvas">{s.content}</div> }));

  return (
    <article className="incident">
      <div className="incident-head px-4 py-3 space-y-2 text-white">
        <div className="flex flex-wrap gap-x-4 gap-y-2 items-center justify-between">
          <div className="flex flex-wrap gap-2 items-center text-xs text-[#BFDBFE]">
            <PriorityBadge priority={incident.priority} solid />
            <StatusBadge status={incident.status} />
            {incident.needs_human_review && <span className="chip bg-amber-100 text-amber-900"><UserCheck size={13} weight="bold" /> Needs human review</span>}
            <span>SLA {incident.sla_target_minutes >= 60 ? `${incident.sla_target_minutes / 60} ${incident.sla_target_minutes === 60 ? "hour" : "hours"}` : `${incident.sla_target_minutes} minutes`}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {incident.status === "OPEN" && <button type="button" onClick={() => onStatus(incident.id, "IN_PROGRESS")} className="btn-primary btn-small ring-1 ring-white/50">Start work</button>}
            {incident.status !== "RESOLVED" && <button type="button" onClick={() => onStatus(incident.id, "RESOLVED")} className="btn-secondary btn-small">Mark as resolved</button>}
            <button type="button" data-testid={exportTestId} onClick={() => onExport(incident)} className="btn-secondary btn-small"><FilePdf size={14} /> Export PDF</button>
          </div>
        </div>
        <p className="text-[17px] font-semibold leading-snug">{incident.summary}</p>
        {incident.evidence_level && (
          <p className="flex flex-wrap items-center gap-2 text-xs text-[#BFDBFE]">Evidence for the likeliest cause: <EvidenceLevel level={incident.evidence_level} /> {levelNote(incident.evidence_level)}</p>
        )}
        <SampleNote incident={incident} />
      </div>
      <Sections items={sections} active={section} onChange={setSection} />
    </article>
  );
}
