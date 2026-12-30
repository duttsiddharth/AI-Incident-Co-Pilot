export const EMPTY_EXTRAS = { alerts: "", changes: "", sample_data: false };

const SAMPLE = {
  alerts: `2026-05-13 10:22:41 WARNING CPU high 88% host=cucm-pub
2026-05-13 10:27:05 ERROR CPU high 95% host=cucm-pub
2026-05-13 10:30:22 ERROR SIP Registration Timeout host=cucm-pub device=SEP001122334455
2026-05-13 10:30:58 ERROR SIP Registration Timeout host=cucm-pub device=SEP001122334460
2026-05-13 10:33:12 WARNING Interface errors host=sw-floor2`,
  changes: `id,time,component,description
CHG-SAMPLE-1,2026-05-13 09:45,cucm-pub,Call detail record export moved to every 5 minutes
CHG-SAMPLE-2,2026-05-13 08:10,mail-01,Mailbox storage increased
CHG-SAMPLE-3,2026-05-13 11:05,cucm-pub,Export job stopped`,
  sample_data: true,
};

const LIMIT = 20000;

const Box = ({ id, label, hint, value, onChange, disabled }) => {
  const readFile = async (event) => {
    const file = event.target.files?.[0];
    if (file) onChange((await file.text()).slice(0, LIMIT));
    event.target.value = "";
  };
  return (
    <div>
      <label htmlFor={id} className="text-sm font-bold block">{label}</label>
      <p id={`${id}-hint`} className="text-xs text-gray-600 mb-1">{hint}</p>
      <textarea id={id} data-testid={id} aria-describedby={`${id}-hint`} maxLength={LIMIT} disabled={disabled} value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-24 p-2 border border-black/20 font-mono text-xs focus:border-black outline-none" />
      <label className="text-xs text-blue-700 underline cursor-pointer focus-within:outline">
        Choose a CSV or text file
        <input type="file" accept=".csv,.txt,.log,text/plain,text/csv" className="sr-only" onChange={readFile} disabled={disabled} />
      </label>
    </div>
  );
};

/** Optional alerts and recent changes to analyze together with the ticket */
export default function ExtraInputs({ value, onChange, disabled }) {
  const set = (part) => (text) => onChange({ ...value, [part]: text, sample_data: false });
  return (
    <details className="mt-3 border border-black/10 p-3" data-testid="extra-inputs">
      <summary className="text-sm font-bold cursor-pointer">Add alerts and recent changes (optional)</summary>
      <div className="space-y-4 mt-3">
        <Box id="alerts-input" label="Alerts and logs" hint="One per line, starting with a date and time. Add host=name to group them. CSV works too."
          value={value.alerts} onChange={set("alerts")} disabled={disabled} />
        <Box id="changes-input" label="Recent changes" hint="CSV with the columns id, time, component, description."
          value={value.changes} onChange={set("changes")} disabled={disabled} />
        <div className="flex gap-3 text-xs">
          <button type="button" data-testid="load-sample-extras" disabled={disabled} onClick={() => onChange(SAMPLE)} className="underline">Load made-up sample data</button>
          <button type="button" disabled={disabled} onClick={() => onChange(EMPTY_EXTRAS)} className="underline">Clear</button>
        </div>
        {value.sample_data && <p className="text-xs font-bold text-amber-800">Sample data, not from a real system</p>}
      </div>
    </details>
  );
}
