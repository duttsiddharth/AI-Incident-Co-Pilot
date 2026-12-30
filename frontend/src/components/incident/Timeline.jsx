import { Bell, Path, Wrench } from "@phosphor-icons/react";
import { Card, KINDS, TONES } from "../kit";

/** Times are shown as they were given. Only times that came with a zone are converted, to UTC. */
export const showTime = (iso) => {
  if (!iso) return "Time not given";
  return iso.slice(0, 16).replace("T", " ") + (/(\+00:00|Z)$/.test(iso) ? " UTC" : "");
};

const STATUSES = { OPEN: "Incident opened here", IN_PROGRESS: "Work started", RESOLVED: "Resolved" };

export const changeTiming = (c) => {
  const gap = c.minutes_before >= 2880 ? `${Math.round(c.minutes_before / 1440)} days` : c.minutes_before >= 120 ? `${Math.round(c.minutes_before / 60)} hours` : `${c.minutes_before} minutes`;
  return {
    BEFORE: `Happened ${gap} before the first sign of trouble`,
    EARLIER: `Happened ${gap} before, so less likely to be linked`,
    AFTER: "Happened after the trouble began",
    UNKNOWN: "Timing can't be compared",
  }[c.timing];
};

export const SampleNote = ({ incident }) => incident.sample_data ? (
  <p className="notice font-semibold" data-testid="sample-note">This answer uses made-up sample alerts or changes, not data from a real system.</p>
) : null;

export default function Timeline({ incident }) {
  const { timeline = [], alert_groups = [], changes = [], status_history = [] } = incident;
  if (!timeline.length && !status_history.length) return <Card title="Timeline" icon={Path} tone="violet"><p className="text-sm text-soft">Nothing in this incident has a time.</p></Card>;
  return (
    <div className="space-y-3" data-testid="timeline">
      <Card title="Timeline" icon={Path} tone="violet">
        {incident.mixed_time_zones && <p className="text-xs font-semibold text-amber-900 mb-2">Some times have no time zone, so the order may be wrong.</p>}
        <ol className="border-l-2 border-line ml-1 pl-4 space-y-2 text-sm">
          {timeline.map((e, i) => (
            <li key={i} className="relative break-words">
              <span className={`absolute -left-[22px] top-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-white ${TONES[KINDS[e.kind].tone].icon}`} aria-hidden="true" />
              <span className="font-mono text-xs text-soft">{showTime(e.time)}</span>{" "}
              <span className={`chip border ${TONES[KINDS[e.kind].tone].chip}`}>{KINDS[e.kind].label}</span>{" "}
              {e.component && <b>{e.component}: </b>}{e.text}
            </li>
          ))}
        </ol>
        {status_history.length > 0 && (
          <>
            <h4 className="text-xs font-bold mt-4 mb-1">In this app</h4>
            <ol className="border-l-2 border-brand-line pl-4 space-y-1 text-sm">
              {status_history.map((s, i) => <li key={i}><span className="font-mono text-xs text-soft">{showTime(s.at)}</span> {STATUSES[s.status] || s.status}</li>)}
            </ol>
          </>
        )}
      </Card>

      {alert_groups.length > 0 && (
        <Card title="Alert groups" icon={Bell} tone="red">
          <p className="text-xs text-soft mb-2">Alerts on the same component, each within 15 minutes of the one before.</p>
          <ul className="space-y-2 text-sm">
            {alert_groups.map((g, i) => (
              <li key={i} className="break-words">
                <b>{g.component || "No component named"}</b>: {g.count} {g.count === 1 ? "alert" : "alerts"}
                <span className="font-mono text-xs text-soft"> {showTime(g.first)}{g.last !== g.first && ` to ${showTime(g.last)}`}</span>
                <div className="text-xs text-soft">{g.messages.join("; ")}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {changes.length > 0 && (
        <Card title="Recent changes" icon={Wrench} tone="amber">
          <p className="text-xs text-soft mb-2">Order in time doesn&apos;t prove that a change caused the incident.</p>
          <ul className="space-y-2 text-sm">
            {changes.map((c, i) => (
              <li key={i} className="break-words">
                <b>{[c.ref, c.component].filter(Boolean).join(", ") || "Change"}</b>: {c.text}
                <div className="text-xs text-soft">
                  {changeTiming(c)}{c.component && `. ${c.same_component ? "This component is named in the incident" : "This component isn't named in the incident"}`}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
