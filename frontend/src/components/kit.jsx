import { useId } from "react";
import { Bell, BookOpen, ClockCounterClockwise, Info, Lightning, Ticket as TicketIcon, Warning, Wrench } from "@phosphor-icons/react";

/** Small shared pieces, so every screen looks the same */

/** One colour per kind of content, the same on every tab. Red and amber are kept for alerts, changes and warnings. */
export const TONES = {
  blue: { head: "bg-blue-50 border-blue-200", icon: "bg-blue-600", text: "text-blue-800", chip: "bg-blue-50 border-blue-200 text-blue-800 hover:border-blue-500", tab: "border-blue-600 bg-blue-50 text-blue-800" },
  violet: { head: "bg-violet-50 border-violet-200", icon: "bg-violet-600", text: "text-violet-800", chip: "bg-violet-50 border-violet-200 text-violet-800 hover:border-violet-500", tab: "border-violet-600 bg-violet-50 text-violet-800" },
  teal: { head: "bg-teal-50 border-teal-200", icon: "bg-teal-700", text: "text-teal-800", chip: "bg-teal-50 border-teal-200 text-teal-800 hover:border-teal-500", tab: "border-teal-700 bg-teal-50 text-teal-800" },
  indigo: { head: "bg-indigo-50 border-indigo-200", icon: "bg-indigo-600", text: "text-indigo-800", chip: "bg-indigo-50 border-indigo-200 text-indigo-800 hover:border-indigo-500", tab: "border-indigo-600 bg-indigo-50 text-indigo-800" },
  amber: { head: "bg-amber-50 border-amber-200", icon: "bg-amber-700", text: "text-amber-900", chip: "bg-amber-50 border-amber-300 text-amber-900 hover:border-amber-600", tab: "border-amber-700 bg-amber-50 text-amber-900" },
  red: { head: "bg-red-50 border-red-200", icon: "bg-red-700", text: "text-red-800", chip: "bg-red-50 border-red-200 text-red-800 hover:border-red-500", tab: "border-red-700 bg-red-50 text-red-800" },
  slate: { head: "bg-slate-100 border-slate-200", icon: "bg-slate-600", text: "text-slate-700", chip: "bg-slate-100 border-slate-300 text-slate-700 hover:border-slate-500", tab: "border-slate-600 bg-slate-100 text-slate-700" },
};

/** The colour, icon and name of each kind of source */
export const KINDS = {
  ticket: { tone: "blue", icon: TicketIcon, label: "Ticket" },
  alert: { tone: "red", icon: Bell, label: "Alert" },
  change: { tone: "amber", icon: Wrench, label: "Change" },
  runbook: { tone: "violet", icon: BookOpen, label: "Runbook" },
  past_incident: { tone: "teal", icon: ClockCounterClockwise, label: "Past incident" },
};

export const IconTile = ({ icon: Icon, tone, size = 14, className = "w-6 h-6" }) => (
  <span className={`${className} rounded-md text-white flex items-center justify-center shrink-0 ${TONES[tone].icon}`} aria-hidden="true"><Icon size={size} weight="bold" /></span>
);

export const Card = ({ title, note, action, icon, tone = "slate", className = "", children, ...rest }) => (
  <section className={`panel overflow-hidden ${className}`} {...rest}>
    {title && (
      <div className={`flex flex-wrap justify-between items-center gap-2 px-4 py-1.5 border-b ${TONES[tone].head}`}>
        <div className="flex items-center gap-2.5">
          {icon && <IconTile icon={icon} tone={tone} />}
          <h3 className={`text-sm font-semibold ${TONES[tone].text}`}>{title}</h3>
        </div>
        {action}
      </div>
    )}
    <div className="px-4 py-3">
      {note && <p className="text-xs text-soft mb-2">{note}</p>}
      {children}
    </div>
  </section>
);

export const PriorityBadge = ({ priority, solid }) => {
  const [style, Icon] = {
    P1: ["bg-red-100 text-red-800", Lightning],
    P2: ["bg-amber-100 text-amber-900", Warning],
    P3: ["bg-blue-100 text-blue-800", Info],
  }[priority] || ["bg-canvas text-soft", Info];
  const bright = { P1: "bg-red-600 text-white", P2: "bg-amber-400 text-amber-950", P3: "bg-blue-600 text-white" }[priority];
  return <span data-testid={`priority-badge-${priority}`} className={`chip ${(solid && bright) || style}`}><Icon weight="fill" size={12} /> {priority}</span>;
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
            className={`flex items-center gap-1.5 px-3 py-2.5 -mb-px rounded-t-lg text-sm font-semibold whitespace-nowrap border-b-2 -outline-offset-2 ${active === s.id ? TONES[s.tone].tab : "border-transparent text-soft hover:bg-canvas"}`}>
            <s.icon size={17} weight={active === s.id ? "fill" : "duotone"} className={TONES[s.tone].text} aria-hidden="true" />
            {s.label}{s.count > 0 && <span className={`rounded-full px-1.5 text-xs text-white ${TONES[s.tone].icon}`}>{s.count}</span>}
          </button>
        ))}
      </div>
      {items.map((s) => (
        <div key={s.id} role="tabpanel" id={`${id}-${s.id}-panel`} aria-labelledby={`${id}-${s.id}`} hidden={active !== s.id}>{s.content}</div>
      ))}
    </>
  );
}
