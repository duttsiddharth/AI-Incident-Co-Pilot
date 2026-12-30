import { useState } from "react";
import { Briefcase, Check, Copy, ListChecks, MagnifyingGlass, PencilSimple, Plugs, Quotes, ShieldWarning, UsersThree, X } from "@phosphor-icons/react";
import { Card, IconTile, KINDS, TONES } from "../kit";

const LEVELS = {
  STRONG: { label: "Strong evidence", note: "Three or more kinds of evidence, including alerts", style: "bg-green-100 text-green-800", edge: "border-l-green-600" },
  SUPPORTED: { label: "Supported", note: "Two kinds of evidence, including this incident", style: "bg-blue-100 text-blue-800", edge: "border-l-blue-600" },
  LIMITED: { label: "Limited evidence", note: "Only one kind of evidence", style: "bg-amber-100 text-amber-800", edge: "border-l-amber-500" },
  UNSUPPORTED: { label: "Unsupported", note: "No source found", style: "bg-red-100 text-red-800", edge: "border-l-red-600" },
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
          const kind = KINDS[e?.kind] || KINDS.ticket;
          return (
            <button key={id} type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}
              title={`${kind.label}: ${e?.source || id}`} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-left border ${TONES[kind.tone].chip} ${open === id ? "ring-2 ring-brand-line" : ""}`}>
              <kind.icon size={13} weight="bold" className="shrink-0" aria-hidden="true" />
              {e?.kind === "ticket" ? `Ticket item ${id.slice(1)}` : (e?.source || id).replace(/ \([^()]+\.md\)$/, "")}
            </button>
          );
        })}
      </div>
      {item && <blockquote className="mt-2 p-3 rounded-r-md bg-canvas border-l-2 border-brand text-xs whitespace-pre-wrap break-words">{item.source && item.kind !== "ticket" && <b className="block mb-1">{item.source}</b>}{item.text.replaceAll("**", "")}</blockquote>}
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

      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm" aria-label="Impact">
        {[["Users affected", impact.users, UsersThree, "blue"], ["Service affected", impact.service, Plugs, "violet"], ["Business effect", impact.business, Briefcase, "amber"]].map(([label, id, icon, tone]) => (
          <div key={label} className={`rounded-xl border px-3 py-2 flex items-center gap-3 min-w-0 ${TONES[tone].head}`}>
            <IconTile icon={icon} tone={tone} size={18} className="w-9 h-9" />
            <div className="min-w-0">
              <dt className={`text-xs font-semibold ${TONES[tone].text}`}>{label}</dt>
              <dd className={`break-words font-medium ${id ? "" : "text-soft"}`}>{text(id)?.replace(/^[A-Z ]{4,30}:\s*/, "") || "Not stated"}</dd>
            </div>
          </div>
        ))}
      </dl>

      <div className="side-by-side">
      <div className="space-y-3 min-w-0">
      {editedCause(incident) && (
        <Card title="Root cause, edited by a person" icon={PencilSimple} tone="indigo"><p className="text-sm whitespace-pre-wrap">{editedCause(incident)}</p></Card>
      )}

      <Card title="Possible causes" icon={MagnifyingGlass} tone="blue" note="The label counts the kinds of source found. It doesn't say how likely the cause is.">
        {hypotheses.length === 0 && <p className="text-sm text-soft">No possible cause was found.</p>}
        <ol className="space-y-2">
          {hypotheses.map((h, i) => (
            <li key={h.id} data-testid={`hypothesis-${h.id}`} className={`rounded-lg border border-line border-l-4 px-3 py-2 text-sm ${(LEVELS[h.evidence_level] || LEVELS.UNSUPPORTED).edge} ${h.status === "CONFIRMED" ? "bg-green-50" : h.status === "REJECTED" ? "bg-canvas" : "bg-white"}`}>
              <div className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-ink text-white text-xs font-semibold flex items-center justify-center shrink-0">{i + 1}</span>
                <span className={`font-semibold flex-1 min-w-0 break-words ${h.status === "REJECTED" ? "line-through" : ""}`}>{h.cause}</span>
                <EvidenceLevel level={h.evidence_level} />
              </div>
              {h.reasoning && <p className="mt-1">{h.reasoning}</p>}
              <Sources ids={h.sources} evidence={evidence} none="No source found for this cause." />
              {h.missing_evidence?.length > 0 && <p className="text-xs text-soft mt-1">Still to check: {h.missing_evidence.join("; ")}</p>}
              {(onJudge || JUDGED[h.status]) && (
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  {JUDGED[h.status] && <span className={`chip ${h.status === "CONFIRMED" ? "bg-green-700 text-white" : "bg-slate-600 text-white"}`}>{JUDGED[h.status]}</span>}
                  {onJudge && <>
                  {h.status !== "CONFIRMED" && <button type="button" onClick={() => onJudge(h.id, "CONFIRMED")} className="btn-confirm"><Check size={13} weight="bold" /> Confirm cause</button>}
                  {h.status !== "REJECTED" && <button type="button" onClick={() => onJudge(h.id, "REJECTED")} className="btn-reject"><X size={13} weight="bold" /> Reject</button>}
                  {h.status !== "POSSIBLE" && <button type="button" onClick={() => onJudge(h.id, "POSSIBLE")} className="link text-xs px-2">Undo</button>}
                  </>}
                </div>
              )}
            </li>
          ))}
        </ol>
      </Card>

      </div>
      <div className="space-y-3 min-w-0">
      <Card title={editedSteps(incident) ? "Steps, edited by a person" : "Recommended steps"} icon={ListChecks} tone="teal" action={
        <button type="button" onClick={() => onCopy(incident.resolution_steps)} className="link text-xs"><Copy size={12} /> Copy</button>
      }>
        {recommendations.length && !editedSteps(incident) ? (
          <ol className="space-y-3 text-sm">
            {recommendations.map((r, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">{i + 1}</span>
                <div className="min-w-0 break-words">
                <span className="font-medium">{r.action}</span>
                {r.changes_service && <span className="chip whitespace-normal ml-2 bg-amber-100 text-amber-900"><ShieldWarning size={13} weight="fill" /> Changes a service, get approval first</span>}
                <Sources ids={r.sources} evidence={evidence} none="General advice, not from a runbook" />
                </div>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm whitespace-pre-wrap">{incident.resolution_steps}</p>}
      </Card>

      <Card title="Facts, in the original words" icon={Quotes} tone="slate">
        {facts.length ? (
          <ul className="list-disc marker:text-brand pl-5 text-sm space-y-1">
            {facts.map((id) => <li key={id} className="break-words">{text(id)}</li>)}
          </ul>
        ) : <p className="text-sm text-soft">No facts were picked out. Check the ticket yourself.</p>}
      </Card>
      </div>
      </div>
    </div>
  );
}
