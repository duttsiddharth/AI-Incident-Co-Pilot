import { useState } from "react";
import { Copy, FilePdf } from "@phosphor-icons/react";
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
          <Card title="Root cause"><p className="text-sm whitespace-pre-wrap">{incident.root_cause}</p></Card>
          <Card title="Resolution steps" action={<button type="button" onClick={() => onCopy(incident.resolution_steps)} className="link text-xs"><Copy size={12} /> Copy</button>}>
            <p className="text-sm whitespace-pre-wrap">{incident.resolution_steps}</p>
          </Card>
        </>
      )}
      {incident.key_signals?.length > 0 && (
        <Card title="Key signals">
          <div className="flex flex-wrap gap-2">{incident.key_signals.map((s, i) => <span key={i} className="chip bg-brand-tint text-brand-dark whitespace-normal">{s}</span>)}</div>
        </Card>
      )}
    </>
  );

  const sections = [
    { id: "causes", label: "Causes and steps", content: causes },
    { id: "timeline", label: "Timeline", count: incident.timeline?.length, content: <Timeline incident={incident} /> },
    { id: "past", label: "Past incidents", count: incident.similar_incidents?.length, content: <PastIncidents items={incident.similar_incidents} /> },
    { id: "updates", label: "Updates", content: (
      <>
        {bridge && (
          <Card title="P1 bridge update" note="Written from the ticket, for the incident call" action={<button type="button" onClick={() => onCopy(incident.bridge_update)} className="link text-xs"><Copy size={12} /> Copy</button>}>
            <p className="text-sm whitespace-pre-wrap break-words rounded-lg bg-ink text-white p-4">{incident.bridge_update}</p>
          </Card>
        )}
        <Updates url={url} incident={incident} onChange={onChange} onCopy={onCopy} />
      </>
    ) },
    { id: "report", label: "Report", content: <PostIncidentReport url={url} incident={incident} onChange={onChange} onExport={(report) => onExportReport(report, incident.id)} /> },
    { id: "ticket", label: "Ticket", content: <Card title="Original ticket"><p className="font-mono text-[13px] whitespace-pre-wrap break-words">{incident.ticket}</p></Card> },
  ].map((s) => ({ ...s, content: <div className="space-y-4 p-4 sm:p-5 bg-canvas">{s.content}</div> }));

  return (
    <article>
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap gap-2 items-center">
          <PriorityBadge priority={incident.priority} />
          <StatusBadge status={incident.status} />
          {incident.needs_human_review && <span className="chip bg-amber-100 text-amber-900">Needs human review</span>}
        </div>
        <p className="text-base sm:text-lg font-medium leading-snug">{incident.summary}</p>
        <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
          <div><dt className="text-xs text-soft mb-1">SLA target</dt><dd className="font-semibold">{incident.sla_target_minutes >= 60 ? `${incident.sla_target_minutes / 60} ${incident.sla_target_minutes === 60 ? "hour" : "hours"}` : `${incident.sla_target_minutes} minutes`}</dd></div>
          {incident.evidence_level && (
            <div><dt className="text-xs text-soft mb-1">Evidence for the likeliest cause</dt><dd className="flex flex-wrap items-center gap-2"><EvidenceLevel level={incident.evidence_level} /><span className="text-xs text-soft">{levelNote(incident.evidence_level)}</span></dd></div>
          )}
        </dl>
        <SampleNote incident={incident} />
        <div className="flex flex-wrap gap-2">
          {incident.status === "OPEN" && <button type="button" onClick={() => onStatus(incident.id, "IN_PROGRESS")} className="btn-primary btn-small">Start work</button>}
          {incident.status !== "RESOLVED" && <button type="button" onClick={() => onStatus(incident.id, "RESOLVED")} className="btn-secondary btn-small">Mark as resolved</button>}
          <button type="button" data-testid={exportTestId} onClick={() => onExport(incident)} className="btn-secondary btn-small"><FilePdf size={14} /> Export PDF</button>
        </div>
      </div>
      <Sections items={sections} active={section} onChange={setSection} />
    </article>
  );
}
