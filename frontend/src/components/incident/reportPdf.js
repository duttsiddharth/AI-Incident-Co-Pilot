import { jsPDF } from "jspdf";

const INK = [17, 24, 39], MUTED = [85, 95, 110], RULE = [220, 224, 230], PANEL = [246, 247, 249], WHITE = [255, 255, 255];
const PRIORITY = { P1: [185, 28, 28], P2: [180, 83, 9], P3: [29, 78, 216] };
const LEVEL = {
  STRONG: ["Strong evidence", [220, 252, 231], [22, 101, 52]], SUPPORTED: ["Supported", [219, 234, 254], [30, 64, 175]],
  LIMITED: ["Limited evidence", [254, 243, 199], [133, 77, 14]], UNSUPPORTED: ["Unsupported", [254, 226, 226], [153, 27, 27]],
};
const KIND = { ticket: ["Ticket", [75, 85, 99]], alert: ["Alert", [185, 28, 28]], change: ["Change", [29, 78, 216]], status: ["Status", [22, 101, 52]] };
const STATUS = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved" };
const JUDGED = { CONFIRMED: "Confirmed by a person", REJECTED: "Rejected by a person", POSSIBLE: "Not decided" };

const LEFT = 16, WIDTH = 178, BOTTOM = 278, TOP = 20;
const pt = 0.3528; // one point in millimetres

/** The built-in PDF fonts only cover Western characters */
const clean = (text) => String(text ?? "").replace(/[\u2010-\u2012]/g, "-").replace(/\u2192/g, "->").replace(/[\u202f\u2009]/g, " ")
  .replace(/[^\n\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, "?");

const gapText = (minutes) => minutes >= 120 ? `${Math.round(minutes / 60)} hours before` : `${minutes} minutes before`;

export function buildReportPDF(report, id) {
  const d = report.details;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  let y = 0;

  const font = (size, bold = false, color = INK) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const lineHeight = (size) => size * pt * 1.38;
  /** Wrap text in the current font size */
  const wrap = (text, width, size, bold = false) => {
    font(size, bold);
    return doc.splitTextToSize(clean(text), width);
  };
  const room = (height) => {
    if (y + height > BOTTOM) { doc.addPage(); y = TOP; }
  };
  const box = (x, top, w, h, fill, edge) => {
    doc.setFillColor(...fill);
    if (edge) { doc.setDrawColor(...edge); doc.setLineWidth(0.25); }
    doc.roundedRect(x, top, w, h, 1.6, 1.6, edge ? "FD" : "F");
  };
  const lines = (rows, x, top, size, bold = false, color = INK) => {
    font(size, bold, color);
    rows.forEach((row, i) => doc.text(row, x, top + size * pt + i * lineHeight(size)));
    return rows.length * lineHeight(size);
  };
  const pill = (text, x, top, fill, color) => {
    font(7.5, true, color);
    const w = doc.getTextWidth(text) + 4;
    box(x, top, w, 4.8, fill);
    font(7.5, true, color);
    doc.text(text, x + 2, top + 3.4);
    return w;
  };
  const heading = (text, keep = 24) => {
    y += 4;
    room(keep);
    font(12, true);
    doc.text(text, LEFT, y + 4);
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.5);
    doc.line(LEFT, y + 6.4, LEFT + 10, y + 6.4);
    y += 10;
  };
  /** A panel that continues on the next page if the text is long */
  const panel = (label, text, missing, accent) => {
    const rows = wrap(text || missing, WIDTH - 14, 10);
    let start = 0;
    while (start < rows.length) {
      room(18);
      const fit = Math.max(1, Math.min(rows.length - start, Math.floor((BOTTOM - y - 12) / lineHeight(10))));
      const height = fit * lineHeight(10) + 12;
      box(LEFT, y, WIDTH, height, PANEL);
      doc.setFillColor(...(text ? accent : [217, 119, 6]));
      doc.rect(LEFT, y, 1.4, height, "F");
      lines([start ? `${label} (continued)` : label], LEFT + 6, y + 3.4, 8, true, MUTED);
      lines(rows.slice(start, start + fit), LEFT + 6, y + 8, 10, false, text ? INK : [146, 64, 14]);
      y += height + 3;
      start += fit;
    }
  };

  // Header
  doc.setFillColor(...INK);
  doc.rect(0, 0, 210, 34, "F");
  lines(["AI INCIDENT CO-PILOT"], LEFT, 9, 8, true, [180, 188, 200]);
  lines([report.title], LEFT, 15, 21, true, WHITE);
  font(8, false, [180, 188, 200]);
  doc.text(`Incident ${id.slice(0, 8)}`, LEFT + WIDTH, 12, { align: "right" });
  y = 41;

  if (report.sample_data) {
    box(LEFT, y, WIDTH, 8, [254, 243, 199]);
    lines(["Sample report. It uses made-up alerts or changes, not data from a real system."], LEFT + 4, y + 2.5, 9, true, [120, 53, 15]);
    y += 12;
  }

  const summary = wrap(report.sections[0].text, WIDTH, 11.5);
  y += lines(summary, LEFT, y, 11.5) + 4;

  // Key facts
  const facts = [["Priority", d.priority], ["Status", STATUS[d.status] || d.status], ["First sign of trouble", d.started || "Not recorded"],
    d.minutes_open === null ? ["Opened in this app", d.opened] : ["Time to resolve in this app", `${d.minutes_open} minutes`]];
  const cell = (WIDTH - 9) / 4;
  facts.forEach(([label, value], i) => {
    const x = LEFT + i * (cell + 3);
    box(x, y, cell, 17, WHITE, RULE);
    lines([label], x + 3.5, y + 3.2, 7.5, false, MUTED);
    if (label === "Priority") {
      pill(String(value), x + 3.5, y + 8.6, PRIORITY[value] || MUTED, WHITE);
    } else {
      lines(wrap(value, cell - 6, 9.5, true).slice(0, 2), x + 3.5, y + 7.6, 9.5, true, value === "Not recorded" ? [146, 64, 14] : INK);
    }
  });
  y += 21;

  if (report.gaps.length) {
    const rows = report.gaps.flatMap((g) => wrap(g, WIDTH - 18, 9.5).map((t, i) => [t, i === 0]));
    const height = rows.length * lineHeight(9.5) + 13;
    room(height);
    box(LEFT, y, WIDTH, height, [255, 251, 235], [252, 211, 77]);
    lines(["To complete before sharing"], LEFT + 5, y + 4, 9.5, true, [120, 53, 15]);
    rows.forEach(([text, first], i) => {
      const rowTop = y + 10 + i * lineHeight(9.5);
      if (first) {
        doc.setDrawColor(180, 83, 9);
        doc.setLineWidth(0.3);
        doc.rect(LEFT + 5, rowTop + 0.5, 2.8, 2.8);
      }
      lines([text], LEFT + 10.5, rowTop, 9.5, false, [120, 53, 15]);
    });
    y += height + 3;
  }

  // Impact
  heading("Impact", 34);
  const third = (WIDTH - 6) / 3;
  const impact = [["Users", d.users], ["Service", d.service], ["Business effect", d.business]].map(([label, value]) => [label, value, wrap(value || "Not recorded", third - 8, 9.5)]);
  const shown = 16; // a longer text is cut here, and the full wording is in the ticket
  const tall = Math.max(...impact.map((c) => Math.min(c[2].length, shown))) * lineHeight(9.5) + 13;
  room(tall);
  impact.forEach(([label, value, rows], i) => {
    const x = LEFT + i * (third + 3);
    box(x, y, third, tall, WHITE, RULE);
    lines([label], x + 4, y + 3.5, 8, true, MUTED);
    const cut = rows.length > shown ? [...rows.slice(0, shown - 1), "(continues in the ticket)"] : rows;
    lines(cut, x + 4, y + 8.5, 9.5, false, value ? INK : [146, 64, 14]);
  });
  y += tall + 3;

  heading("Cause and fix");
  panel("Confirmed cause", d.confirmed_cause, "Not recorded. A person needs to confirm the cause.", [22, 101, 52]);
  panel("What fixed it", d.fix, "Not recorded", [22, 101, 52]);

  if (d.causes.length) {
    heading("Causes considered", 30);
    d.causes.forEach((c, i) => {
      const name = wrap(`${i + 1}. ${c.cause}`, WIDTH, 10, true);
      const sources = wrap(c.sources === "none" ? "No source found" : `Sources: ${c.sources}`, WIDTH, 8.5);
      room(Math.min(name.length * lineHeight(10) + sources.length * lineHeight(8.5) + 12, 200));
      y += lines(name, LEFT, y, 10, true) + 1;
      const [text, fill, color] = LEVEL[c.level] || LEVEL.UNSUPPORTED;
      const w = pill(text, LEFT, y, fill, color);
      lines([JUDGED[c.status] || ""], LEFT + w + 3, y + 0.9, 8.5, c.status !== "POSSIBLE", c.status === "POSSIBLE" ? MUTED : INK);
      y += 6.4;
      y += lines(sources, LEFT, y, 8.5, false, MUTED) + 2.5;
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.2);
      if (i < d.causes.length - 1) doc.line(LEFT, y, LEFT + WIDTH, y);
      y += 2.5;
    });
  }

  if (d.changes.length) {
    heading("Changes in the 24 hours before", 34);
    y += lines(["Order in time doesn't prove that a change was the cause."], LEFT, y, 9, false, MUTED) + 2;
    const columns = [["Change", 32], ["Component", 32], ["What changed", 80], ["When", 34]];
    const header = () => {
      doc.setFillColor(...INK);
      doc.rect(LEFT, y, WIDTH, 7, "F");
      let x = LEFT;
      columns.forEach(([name, w]) => { lines([name], x + 3, y + 2.1, 8, true, WHITE); x += w; });
      y += 7;
    };
    header();
    d.changes.forEach((c, n) => {
      const cells = [c.ref || "No number", c.component || "Not named", c.text, gapText(c.minutes_before)]
        .map((text, i) => wrap(text, columns[i][1] - 5, 8.5).slice(0, 12));
      const height = Math.max(...cells.map((r) => r.length)) * lineHeight(8.5) + 4;
      const page = doc.getNumberOfPages();
      room(height);
      if (doc.getNumberOfPages() !== page) header();
      if (n % 2 === 0) { doc.setFillColor(...PANEL); doc.rect(LEFT, y, WIDTH, height, "F"); }
      let x = LEFT;
      cells.forEach((rows, i) => { lines(rows, x + 3, y + 2, 8.5, i === 0); x += columns[i][1]; });
      y += height;
    });
    y += 3;
  }

  if (d.timeline.length) {
    heading("Timeline", 30);
    const dot = LEFT + 43, textLeft = dot + 7;
    d.timeline.forEach((e, i) => {
      const [name, color] = KIND[e.kind] || KIND.ticket;
      const rows = wrap(`${e.component ? `${e.component}: ` : ""}${e.text}`, LEFT + WIDTH - textLeft - 17, 9.5).slice(0, 12);
      const height = rows.length * lineHeight(9.5) + 3.2;
      room(height);
      if (i < d.timeline.length - 1) {
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.6);
        doc.line(dot, y + 1.8, dot, Math.min(y + height + 1.8, BOTTOM));
      }
      doc.setFillColor(...color);
      doc.circle(dot, y + 1.8, 1.4, "F");
      lines([e.time || "Time not given"], LEFT, y, 8.5, false, MUTED);
      lines([name], textLeft, y + 0.2, 8.5, true, color);
      lines(rows, textLeft + 15, y, 9.5);
      y += height;
    });
    y += 2;
  }

  heading("Follow-up actions");
  panel("Actions, each with an owner and date", d.follow_up, "Not recorded", [29, 78, 216]);

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.2);
    doc.line(LEFT, 284, LEFT + WIDTH, 284);
    font(7.5, false, MUTED);
    doc.text(`${report.sample_data ? "Sample data. " : ""}Prepared with AI Incident Co-Pilot (prototype). Check before sharing.`, LEFT, 289);
    doc.text(`Page ${page} of ${pages}`, LEFT + WIDTH, 289, { align: "right" });
  }
  doc.setProperties({ title: `${report.title} ${id.slice(0, 8)}` });
  return doc;
}
