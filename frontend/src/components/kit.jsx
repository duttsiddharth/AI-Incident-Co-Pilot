import { useId } from "react";
import { Lightning, Warning, Info } from "@phosphor-icons/react";

/** Small shared pieces, so every screen looks the same */

export const Card = ({ title, note, action, className = "", children, ...rest }) => (
  <section className={`panel p-4 sm:p-5 ${className}`} {...rest}>
    {title && (
      <div className="flex flex-wrap justify-between items-start gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {note && <p className="text-xs text-soft mt-0.5">{note}</p>}
        </div>
        {action}
      </div>
    )}
    {children}
  </section>
);

export const PriorityBadge = ({ priority }) => {
  const [style, Icon] = {
    P1: ["bg-red-100 text-red-800", Lightning],
    P2: ["bg-amber-100 text-amber-900", Warning],
    P3: ["bg-blue-100 text-blue-800", Info],
  }[priority] || ["bg-canvas text-soft", Info];
  return <span data-testid={`priority-badge-${priority}`} className={`chip ${style}`}><Icon weight="fill" size={12} /> {priority}</span>;
};

export const STATUS_LABEL = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved" };
const STATUS_DOT = { OPEN: "bg-red-600", IN_PROGRESS: "bg-amber-500", RESOLVED: "bg-green-600" };

export const StatusBadge = ({ status }) => (
  <span data-testid={`status-badge-${status}`} className="chip bg-white border border-line text-ink">
    <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[status] || "bg-soft"}`} /> {STATUS_LABEL[status] || status}
  </span>
);

export const Empty = ({ icon: Icon, title, children, action }) => (
  <div className="px-6 py-14 flex flex-col items-center text-center">
    <span className="w-12 h-12 rounded-full bg-brand-tint text-brand flex items-center justify-center mb-4"><Icon size={24} /></span>
    <p className="font-semibold">{title}</p>
    <p className="text-sm text-soft mt-1 max-w-md">{children}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const Loading = ({ children }) => (
  <div className="px-6 py-14 flex flex-col items-center text-center" role="status">
    <span className="w-8 h-8 rounded-full border-[3px] border-brand-line border-t-brand animate-spin mb-4" />
    <p className="text-sm text-soft">{children}</p>
  </div>
);

/** Tabs whose panels stay loaded, so half-written text isn't lost when someone looks at another tab */
export function Sections({ items, active, onChange }) {
  const id = useId();
  const move = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = items[(items.findIndex((s) => s.id === active) + step + items.length) % items.length];
    onChange(next.id);
    document.getElementById(`${id}-${next.id}`)?.focus();
  };
  return (
    <>
      <div role="tablist" onKeyDown={move} className="flex gap-1 overflow-x-auto border-b border-line px-2 sm:px-3">
        {items.map((s) => (
          <button key={s.id} type="button" role="tab" id={`${id}-${s.id}`} aria-selected={active === s.id} aria-controls={`${id}-${s.id}-panel`}
            tabIndex={active === s.id ? 0 : -1} data-testid={`section-${s.id}`} onClick={() => onChange(s.id)}
            className={`px-3 py-3 -mb-px text-sm font-medium whitespace-nowrap border-b-2 -outline-offset-2 ${active === s.id ? "border-brand text-brand" : "border-transparent text-soft hover:text-ink"}`}>
            {s.label}{s.count > 0 && <span className="ml-1.5 rounded-full bg-canvas px-1.5 text-xs text-soft">{s.count}</span>}
          </button>
        ))}
      </div>
      {items.map((s) => (
        <div key={s.id} role="tabpanel" id={`${id}-${s.id}-panel`} aria-labelledby={`${id}-${s.id}`} hidden={active !== s.id}>{s.content}</div>
      ))}
    </>
  );
}
