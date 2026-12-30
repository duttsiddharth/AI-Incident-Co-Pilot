import { useState } from "react";
import { Copy } from "@phosphor-icons/react";
import { Card } from "../kit";

const LEVELS = {
  STRONG: { label: "Strong evidence", note: "Three or more kinds of evidence, including alerts", style: "bg-green-100 text-green-800" },
  SUPPORTED: { label: "Supported", note: "Two kinds of evidence, including this incident", style: "bg-blue-100 text-blue-800" },
  LIMITED: { label: "Limited evidence", note: "Only one kind of evidence", style: "bg-amber-100 text-amber-800" },
  UNSUPPORTED: { label: "Unsupported", note: "No source found", style: "bg-red-100 text-red-800" },
};
export const levelLabel = (level) => (LEVELS[level] || LEVELS.UNSUPPORTED).label;

export const EvidenceLevel = ({ level }) => (
  <span data-testid="evidence-level" className={`chip ${(LEVELS[level] || LEVELS.UNSUPPORTED).style}`}>
    {levelLabel(level)}
  </span>
);

export const levelNote = (level) => (LEVELS[level] || LEVELS.UNSUPPORTED).note;

/** Text a person typed over the AI's answer, or null */
export const editedCause = ({ hypotheses, root_cause }) =>
  hypotheses?.length && root_cause !== hypotheses[0].cause ? root_cause : null;
export const editedSteps = ({ recommendations, resolution_steps }) =>
  recommendations?.length && resolution_steps !== recommendations.map((r, i) => `${i + 1}. ${r.action}`).join("\n") ? resolution_steps : null;

/** Buttons for the sources behind a statement. Each opens the original wording. */
const Sources = ({ ids, evidence, none }) => {
  const [open, setOpen] = useState(null);
  const item = evidence.find((e) => e.id === open);
  if (!ids?.length) return <p className="text-xs text-soft mt-1">{none}</p>;
  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-soft">Sources:</span>
        {ids.map((id) => {
          const e = evidence.find((x) => x.id === id);
          return (
            <button key={id} type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}
              className={`rounded-md px-2 py-1 text-xs text-left border ${open === id ? "border-brand bg-brand-tint" : "border-line hover:border-brand"}`}>
              {e?.kind === "ticket" ? `Ticket item ${id.slice(1)}` : e?.source || id}
            </button>
          );
        })}
      </div>
      {item && <blockquote className="mt-2 p-3 rounded-r-md bg-canvas border-l-2 border-brand text-xs whitespace-pre-wrap break-words">{item.text.replaceAll("**", "")}</blockquote>}
    </div>
  );
};

const JUDGED = { CONFIRMED: "Confirmed by a person", REJECTED: "Rejected by a person" };

export default function EvidencePanel({ incident, onJudge, onCopy }) {
  const { evidence = [], facts = [], hypotheses = [], recommendations = [], impact = {} } = incident;
  const text = (id) => evidence.find((e) => e.id === id)?.text;

  return (
    <div className="space-y-3" data-testid="evidence-panel">
      {!incident.runbook_match && (
        <p className="notice" data-testid="no-runbook">
          No runbook covers this ticket. The steps below are general advice.
        </p>
      )}

      <Card>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm" aria-label="Impact">
          {[["Users affected", impact.users], ["Service affected", impact.service], ["Business effect", impact.business]].map(([label, id]) => (
            <div key={label}>
              <dt className="text-xs font-medium text-soft">{label}</dt>
              <dd className={`break-words ${id ? "" : "text-soft"}`}>{text(id)?.replace(/^[A-Z ]{4,30}:\s*/, "") || "Not stated"}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="side-by-side">
      <div className="space-y-3 min-w-0">
      {editedCause(incident) && (
        <Card title="Root cause, edited by a person"><p className="text-sm whitespace-pre-wrap">{editedCause(incident)}</p></Card>
      )}

      <Card title="Possible causes" note="The label counts the kinds of source found. It doesn't say how likely the cause is.">
        {hypotheses.length === 0 && <p className="text-sm text-soft">No possible cause was found.</p>}
        <ol className="divide-y divide-line">
          {hypotheses.map((h) => (
            <li key={h.id} data-testid={`hypothesis-${h.id}`} className={`py-3 first:pt-0 last:pb-0 text-sm ${h.status === "REJECTED" ? "opacity-70" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`font-semibold ${h.status === "REJECTED" ? "line-through" : ""}`}>{h.cause}</span>
                <EvidenceLevel level={h.evidence_level} />
                {JUDGED[h.status] && <span className="text-xs font-semibold">{JUDGED[h.status]}</span>}
              </div>
              {h.reasoning && <p className="mt-1">{h.reasoning}</p>}
              <Sources ids={h.sources} evidence={evidence} none="No source found for this cause." />
              {h.missing_evidence?.length > 0 && <p className="text-xs text-soft mt-1">Still to check: {h.missing_evidence.join("; ")}</p>}
              {onJudge && (
                <div className="flex gap-2 mt-2">
                  {h.status !== "CONFIRMED" && <button type="button" onClick={() => onJudge(h.id, "CONFIRMED")} className="btn-secondary btn-small">Confirm cause</button>}
                  {h.status !== "REJECTED" && <button type="button" onClick={() => onJudge(h.id, "REJECTED")} className="btn-secondary btn-small">Reject</button>}
                  {h.status !== "POSSIBLE" && <button type="button" onClick={() => onJudge(h.id, "POSSIBLE")} className="link text-xs px-2">Undo</button>}
                </div>
              )}
            </li>
          ))}
        </ol>
      </Card>

      </div>
      <div className="space-y-3 min-w-0">
      <Card title={editedSteps(incident) ? "Steps, edited by a person" : "Recommended steps"} action={
        <button type="button" onClick={() => onCopy(incident.resolution_steps)} className="link text-xs"><Copy size={12} /> Copy</button>
      }>
        {recommendations.length && !editedSteps(incident) ? (
          <ol className="list-decimal pl-5 space-y-3 text-sm">
            {recommendations.map((r, i) => (
              <li key={i} className="break-words">
                {r.action}
                {r.changes_service && <span className="chip whitespace-normal ml-2 bg-amber-100 text-amber-900">Changes a service, get approval first</span>}
                <Sources ids={r.sources} evidence={evidence} none="General advice, not from a runbook" />
              </li>
            ))}
          </ol>
        ) : <p className="text-sm whitespace-pre-wrap">{incident.resolution_steps}</p>}
      </Card>

      <Card title="Facts, in the original words">
        {facts.length ? (
          <ul className="list-disc pl-5 text-sm space-y-1">
            {facts.map((id) => <li key={id} className="break-words">{text(id)}</li>)}
          </ul>
        ) : <p className="text-sm text-soft">No facts were picked out. Check the ticket yourself.</p>}
      </Card>
      </div>
      </div>
    </div>
  );
}
