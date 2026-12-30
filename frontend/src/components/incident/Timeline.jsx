/** Times are shown as they were given. Only times that came with a zone are converted, to UTC. */
export const showTime = (iso) => {
  if (!iso) return "Time not given";
  return iso.slice(0, 16).replace("T", " ") + (/(\+00:00|Z)$/.test(iso) ? " UTC" : "");
};

const KINDS = { ticket: "Ticket", alert: "Alert", change: "Change" };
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

const Card = ({ title, children }) => (
  <section className="bg-white border border-black/10 p-4">
    <h3 className="text-xs font-mono text-gray-500 mb-2">{title}</h3>
    {children}
  </section>
);

export const SampleNote = ({ incident }) => incident.sample_data ? (
  <p className="border border-amber-300 bg-amber-50 p-3 text-sm font-bold" data-testid="sample-note">This answer uses made-up sample alerts or changes, not data from a real system.</p>
) : null;

export default function Timeline({ incident }) {
  const { timeline = [], alert_groups = [], changes = [], status_history = [] } = incident;
  if (!timeline.length && !status_history.length) return null;
  return (
    <div className="space-y-4" data-testid="timeline">
      <Card title="TIMELINE">
        {incident.mixed_time_zones && <p className="text-xs font-bold text-amber-800 mb-2">Some times have no time zone, so the order may be wrong.</p>}
        <ol className="border-l-2 border-black/20 pl-4 space-y-2 text-sm">
          {timeline.map((e, i) => (
            <li key={i} className="break-words">
              <span className="font-mono text-xs text-gray-600">{showTime(e.time)}</span>{" "}
              <span className="px-1.5 py-0.5 text-xs font-bold bg-gray-100">{KINDS[e.kind]}</span>{" "}
              {e.component && <b>{e.component}: </b>}{e.text}
            </li>
          ))}
        </ol>
        {status_history.length > 0 && (
          <>
            <h4 className="text-xs font-bold mt-4 mb-1">In this app</h4>
            <ol className="border-l-2 border-black/20 pl-4 space-y-1 text-sm">
              {status_history.map((s, i) => <li key={i}><span className="font-mono text-xs text-gray-600">{showTime(s.at)}</span> {STATUSES[s.status] || s.status}</li>)}
            </ol>
          </>
        )}
      </Card>

      {alert_groups.length > 0 && (
        <Card title="ALERT GROUPS">
          <p className="text-xs text-gray-600 mb-2">Alerts on the same component, each within 15 minutes of the one before.</p>
          <ul className="space-y-2 text-sm">
            {alert_groups.map((g, i) => (
              <li key={i} className="break-words">
                <b>{g.component || "No component named"}</b>: {g.count} {g.count === 1 ? "alert" : "alerts"}
                <span className="font-mono text-xs text-gray-600"> {showTime(g.first)}{g.last !== g.first && ` to ${showTime(g.last)}`}</span>
                <div className="text-xs text-gray-700">{g.messages.join("; ")}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {changes.length > 0 && (
        <Card title="RECENT CHANGES">
          <p className="text-xs text-gray-600 mb-2">Order in time doesn&apos;t prove that a change caused the incident.</p>
          <ul className="space-y-2 text-sm">
            {changes.map((c, i) => (
              <li key={i} className="break-words">
                <b>{[c.ref, c.component].filter(Boolean).join(", ") || "Change"}</b>: {c.text}
                <div className="text-xs text-gray-700">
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
