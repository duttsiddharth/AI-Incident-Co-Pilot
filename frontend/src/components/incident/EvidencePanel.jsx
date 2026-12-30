import { useState } from "react";
import { Copy } from "@phosphor-icons/react";

const LEVELS = {
  STRONG: { label: "Strong evidence", note: "Three or more kinds of evidence, including alerts", style: "bg-green-100 text-green-800" },
  SUPPORTED: { label: "Supported", note: "Two kinds of evidence, including this incident", style: "bg-blue-100 text-blue-800" },
  LIMITED: { label: "Limited evidence", note: "Only one kind of evidence", style: "bg-amber-100 text-amber-800" },
  UNSUPPORTED: { label: "Unsupported", note: "No source found", style: "bg-red-100 text-red-800" },
};
export const levelLabel = (level) => (LEVELS[level] || LEVELS.UNSUPPORTED).label;

export const EvidenceLevel = ({ level }) => (
  <span data-testid="evidence-level" className={`px-2 py-0.5 text-xs font-bold ${(LEVELS[level] || LEVELS.UNSUPPORTED).style}`}>
    {levelLabel(level)}
  </span>
);

export const levelNote = (level) => (LEVELS[level] || LEVELS.UNSUPPORTED).note;

/** Text a person typed over the AI's answer, or null */
export const editedCause = ({ hypotheses, root_cause }) =>
  hypotheses?.length && root_cause !== hypotheses[0].cause ? root_cause : null;
export const editedSteps = ({ recommendations, resolution_steps }) =>
  recommendations?.length && resolution_steps !== recommendations.map((r, i) => `${i + 1}. ${r.action}`).join("\n") ? resolution_steps : null;

const Card = ({ title, action, children }) => (
  <section className="bg-white border border-black/10 p-4">
    <div className="flex justify-between items-start gap-2 mb-2">
      <h3 className="text-xs font-mono text-gray-500">{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

/** Buttons for the sources behind a statement. Each opens the original wording. */
const Sources = ({ ids, evidence, none }) => {
  const [open, setOpen] = useState(null);
  const item = evidence.find((e) => e.id === open);
  if (!ids?.length) return <p className="text-xs text-gray-600 mt-1">{none}</p>;
  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-gray-600">Sources:</span>
        {ids.map((id) => {
          const e = evidence.find((x) => x.id === id);
          return (
            <button key={id} type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}
              className={`px-2 py-1 text-xs text-left border ${open === id ? "border-black bg-gray-100" : "border-black/20 hover:border-black"}`}>
              {e?.kind === "ticket" ? `Ticket item ${id.slice(1)}` : e?.source || id}
            </button>
          );
        })}
      </div>
      {item && <blockquote className="mt-2 p-2 bg-gray-50 border-l-2 border-black/30 text-xs whitespace-pre-wrap break-words">{item.text.replaceAll("**", "")}</blockquote>}
    </div>
  );
};

const JUDGED = { CONFIRMED: "Confirmed by a person", REJECTED: "Rejected by a person" };

export default function EvidencePanel({ incident, onJudge, onCopy }) {
  const { evidence = [], facts = [], hypotheses = [], recommendations = [], impact = {} } = incident;
  const text = (id) => evidence.find((e) => e.id === id)?.text;

  return (
    <div className="space-y-4" data-testid="evidence-panel">
      {!incident.runbook_match && (
        <p className="border border-amber-300 bg-amber-50 p-3 text-sm" data-testid="no-runbook">
          No runbook covers this ticket. The steps below are general advice.
        </p>
      )}

      <Card title="IMPACT">
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          {[["Users", impact.users], ["Service", impact.service], ["Business effect", impact.business]].map(([label, id]) => (
            <div key={label}>
              <dt className="font-bold">{label}</dt>
              <dd className={`break-words ${id ? "" : "text-gray-600"}`}>{text(id) || "Not stated"}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="FACTS, IN THE ORIGINAL WORDS">
        {facts.length ? (
          <ul className="list-disc pl-5 text-sm space-y-1">
            {facts.map((id) => <li key={id} className="break-words">{text(id)}</li>)}
          </ul>
        ) : <p className="text-sm text-gray-600">No facts were picked out. Check the ticket yourself.</p>}
      </Card>

      {editedCause(incident) && (
        <Card title="ROOT CAUSE, EDITED BY A PERSON"><p className="text-sm whitespace-pre-wrap">{editedCause(incident)}</p></Card>
      )}

      <Card title="POSSIBLE CAUSES">
        {hypotheses.length === 0 && <p className="text-sm text-gray-600">No possible cause was found.</p>}
        <ol className="space-y-4">
          {hypotheses.map((h) => (
            <li key={h.id} data-testid={`hypothesis-${h.id}`} className={`text-sm ${h.status === "REJECTED" ? "opacity-70" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`font-bold ${h.status === "REJECTED" ? "line-through" : ""}`}>{h.cause}</span>
                <EvidenceLevel level={h.evidence_level} />
                {JUDGED[h.status] && <span className="text-xs font-bold">{JUDGED[h.status]}</span>}
              </div>
              {h.reasoning && <p className="mt-1">{h.reasoning}</p>}
              <Sources ids={h.sources} evidence={evidence} none="No source found for this cause." />
              {h.missing_evidence?.length > 0 && <p className="text-xs text-gray-600 mt-1">Still to check: {h.missing_evidence.join("; ")}</p>}
              {onJudge && (
                <div className="flex gap-2 mt-2">
                  {h.status !== "CONFIRMED" && <button type="button" onClick={() => onJudge(h.id, "CONFIRMED")} className="px-3 py-1 border border-black/30 text-xs hover:border-black">Confirm cause</button>}
                  {h.status !== "REJECTED" && <button type="button" onClick={() => onJudge(h.id, "REJECTED")} className="px-3 py-1 border border-black/30 text-xs hover:border-black">Reject</button>}
                  {h.status !== "POSSIBLE" && <button type="button" onClick={() => onJudge(h.id, "POSSIBLE")} className="px-3 py-1 text-xs underline">Undo</button>}
                </div>
              )}
            </li>
          ))}
        </ol>
      </Card>

      <Card title={editedSteps(incident) ? "STEPS, EDITED BY A PERSON" : "RECOMMENDED STEPS"} action={
        <button type="button" onClick={() => onCopy(incident.resolution_steps)} className="text-xs text-blue-700 hover:underline flex items-center gap-1"><Copy size={12} /> Copy</button>
      }>
        {recommendations.length && !editedSteps(incident) ? (
          <ol className="list-decimal pl-5 space-y-3 text-sm">
            {recommendations.map((r, i) => (
              <li key={i} className="break-words">
                {r.action}
                {r.changes_service && <span className="ml-2 px-2 py-0.5 text-xs font-bold bg-amber-100 text-amber-800">Changes a service, get approval first</span>}
                <Sources ids={r.sources} evidence={evidence} none="General advice, not from a runbook" />
              </li>
            ))}
          </ol>
        ) : <p className="text-sm whitespace-pre-wrap">{incident.resolution_steps}</p>}
      </Card>
    </div>
  );
}
