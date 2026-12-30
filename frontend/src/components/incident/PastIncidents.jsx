import { useEffect, useState } from "react";
import axios from "axios";
import { toast } from "sonner";

export const ORIGINS = { SAMPLE: "made-up sample", IMPORTED: "from your imported list", OWN: "from this session" };

/** Import a CSV of past incidents, kept for this session only */
export function ImportPastIncidents({ url, disabled }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    axios.get(url).then((r) => setCount(r.data.imported)).catch(() => {});
  }, [url]);

  const choose = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const { data } = await axios.post(url, { csv: await file.text() });
      setCount(data.imported);
      toast.success(`Imported: ${data.imported}`);
    } catch (error) {
      const detail = error.response?.data?.detail;
      toast.error(typeof detail === "string" ? detail : "This file is too large. The limit is 200,000 characters.");
    }
  };
  const remove = async () => {
    try {
      await axios.delete(url);
      setCount(0);
    } catch {
      toast.error("The list couldn't be removed");
    }
  };

  return (
    <details className="mt-3 border border-black/10 p-3" data-testid="import-past">
      <summary className="text-sm font-bold cursor-pointer">Use your past incidents (optional)</summary>
      <p className="text-xs text-gray-600 mt-2">
        CSV with the columns id, date, summary, cause, fix. Up to 300 rows. It is kept in memory for your session only, and any match is sent to the AI with your ticket. Remove personal and confidential data first.
      </p>
      <p className="text-sm mt-2" data-testid="imported-count">{count ? `${count} past ${count === 1 ? "incident" : "incidents"} imported` : "Nothing imported. A small made-up sample is shown instead."}</p>
      <div className="flex gap-3 mt-1 text-xs">
        <label className="text-blue-700 underline cursor-pointer focus-within:outline">
          Choose a CSV file
          <input data-testid="past-file" type="file" accept=".csv,text/csv" className="sr-only" onChange={choose} disabled={disabled} />
        </label>
        {count > 0 && <button type="button" onClick={remove} className="underline">Remove</button>}
      </div>
    </details>
  );
}

export default function PastIncidents({ items = [] }) {
  if (!items.length) return null;
  const sample = items.every((i) => i.origin === "SAMPLE");
  return (
    <section className="bg-white border border-black/10 p-4" data-testid="past-incidents">
      <h3 className="text-xs font-mono text-gray-500 mb-2">SIMILAR PAST INCIDENTS</h3>
      {sample && <p className="text-xs font-bold text-amber-800 mb-2">Made-up sample to show the feature. It isn&apos;t used as evidence.</p>}
      <ul className="space-y-3 text-sm">
        {items.map((p, i) => (
          <li key={i} className="break-words">
            <b>{p.ref || "Past incident"}</b> <span className="text-xs text-gray-600">{[p.date, ORIGINS[p.origin]].filter(Boolean).join(", ")}</span>
            <p>{p.summary}</p>
            <p><b>Cause:</b> {p.cause || "Not recorded"}</p>
            <p><b>Fix:</b> {p.fix || "Not recorded"}</p>
            <p className="text-xs text-gray-600">Matched on: {p.shared_words.join(", ")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
