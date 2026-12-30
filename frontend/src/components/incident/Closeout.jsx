import { useEffect, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Card, IconTile } from "../kit";
import { ChartLineUp, Copy, FilePdf, FileText, Gear, Megaphone, UsersThree } from "@phosphor-icons/react";

const AUDIENCES = [["technical", "For engineers", Gear, "violet"], ["leadership", "For managers", ChartLineUp, "blue"], ["users", "For affected users", UsersThree, "teal"]];

/** Draft updates for three audiences. A person checks and sends them; the app never sends anything. */
export function Updates({ url, incident, onChange, onCopy }) {
  const [busy, setBusy] = useState(false);
  const drafts = incident.communications || {};
  const draft = async () => {
    setBusy(true);
    try {
      const { data } = await axios.post(`${url}/${incident.id}/communications`);
      onChange({ ...incident, communications: data });
    } catch {
      toast.error("The updates couldn't be drafted. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const ready = AUDIENCES.some(([key]) => drafts[key]);
  return (
    <Card title="Draft updates" icon={Megaphone} tone="indigo" data-testid="updates">
      <p className="text-sm">Check each draft and fill in anything in [brackets]. Nothing is sent from here.</p>
      <button type="button" data-testid="draft-updates" onClick={draft} disabled={busy} className="mt-2 btn-primary">
        {busy ? "Drafting..." : ready ? "Draft again" : "Draft updates"}
      </button>
      {ready && (
        <div className="space-y-3 mt-3">
          {AUDIENCES.filter(([key]) => drafts[key]).map(([key, label, icon, tone]) => (
            <div key={key} className="rounded-lg border border-line p-4">
              <div className="flex flex-wrap justify-between gap-2 mb-1">
                <h4 className="text-sm font-semibold flex items-center gap-2"><IconTile icon={icon} tone={tone} />{label} <span className="font-normal text-xs text-soft">{drafts[key].written_by === "AI" ? "AI draft" : "Standard wording"}</span></h4>
                <button type="button" onClick={() => onCopy(drafts[key].text)} className="link text-xs"><Copy size={12} /> Copy</button>
              </div>
              <p className="text-sm whitespace-pre-wrap break-words">{drafts[key].text}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** The post-incident report, with the parts only a person can fill in */
export function PostIncidentReport({ url, incident, onChange, onExport }) {
  const [fix, setFix] = useState("");
  const [actions, setActions] = useState("");
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setFix(incident.fix_summary || "");
    setActions(incident.follow_up_actions || "");
  }, [incident.id, incident.fix_summary, incident.follow_up_actions]);
  // Once the incident changes, an earlier report is out of date, so it is hidden
  const report = created?.updated_at === incident.updated_at ? created?.report : null;

  const create = async () => {
    setBusy(true);
    try {
      const path = `${url}/${incident.id}`;
      const saved = await axios.patch(path, { fix_summary: fix, follow_up_actions: actions });
      const { data } = await axios.get(`${path}/report`);
      onChange(saved.data);
      setCreated({ report: data, updated_at: saved.data.updated_at });
    } catch {
      toast.error("The report couldn't be created. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Post-incident report" icon={FileText} tone="blue" data-testid="report">
      <div className="space-y-3">
        {[["What fixed it", fix, setFix, "fix-summary"], ["Follow-up actions, with an owner and date", actions, setActions, "follow-up"]].map(([label, value, set, id]) => (
          <label key={id} className="block text-sm font-semibold">{label}
            <textarea data-testid={id} value={value} maxLength={5000} onChange={(e) => set(e.target.value)}
              className="field block h-20 mt-1 font-normal" />
          </label>
        ))}
        <button type="button" data-testid="create-report" onClick={create} disabled={busy} className="btn-primary">
          {busy ? "Creating..." : "Save and create report"}
        </button>
      </div>
      {report && (
        <div className="mt-4 border-t pt-3" data-testid="report-preview">
          {report.gaps.length > 0 && (
            <div className="notice mb-3">
              <b>Still missing</b>
              <ul className="list-disc pl-5">{report.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
            </div>
          )}
          {report.sections.map((s) => (
            <div key={s.heading} className="mb-3 text-sm border-l-4 border-brand-line pl-3">
              <h4 className="font-semibold text-blue-800">{s.heading}</h4>
              <p className="whitespace-pre-wrap break-words">{s.text}</p>
            </div>
          ))}
          <button type="button" data-testid="download-report" onClick={() => onExport(report)} className="btn-primary">
            <FilePdf size={16} weight="fill" /> Download report
          </button>
        </div>
      )}
    </Card>
  );
}
