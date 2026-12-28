// Statement and receipt tools: a CSV download and a print window (which can
// be saved as a PDF). Everything is built in the browser from the member's
// own transaction list, nothing is sent anywhere.

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const naira = (value) =>
  `₦${Number(value || 0).toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

const signed = (tx) => `${tx.direction === "debit" ? "−" : "+"}${naira(tx.amount)}`;

const dateOf = (tx) => {
  const d = new Date(tx.date);
  return Number.isNaN(d.getTime()) ? null : d;
};

const fmtDate = (d) =>
  d ? d.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "—";
const fmtTime = (d) =>
  d ? d.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" }) : "";

/** Keeps the transactions from `from` to `to` (both "YYYY-MM-DD", both optional, both included). */
export function filterByDate(rows, from, to) {
  const start = from ? new Date(`${from}T00:00:00`) : null;
  const end = to ? new Date(`${to}T23:59:59.999`) : null;
  return rows.filter((tx) => {
    const d = dateOf(tx);
    if (!d) return !start && !end;
    if (start && d < start) return false;
    if (end && d > end) return false;
    return true;
  });
}

// A cell that starts with = + - @ could be run as a formula by Excel.
const csvCell = (value) => {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export function downloadCsv(rows, filename = "statement.csv") {
  const head = ["Date", "Time", "Type", "Description", "Status", "Direction", "Amount (NGN)", "Reference"];
  const lines = rows.map((tx) => {
    const d = dateOf(tx);
    return [
      fmtDate(d),
      fmtTime(d),
      tx.type,
      tx.description,
      tx.status,
      tx.direction === "debit" ? "Money out" : "Money in",
      Number(tx.amount || 0),
      tx.reference || "",
    ]
      .map(csvCell)
      .join(",");
  });
  // The leading mark lets Excel read the ₦ and accents correctly.
  const blob = new Blob(["\uFEFF" + [head.map(csvCell).join(","), ...lines].join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const PAGE_STYLE = `
  *{box-sizing:border-box} body{font-family:Segoe UI,Arial,sans-serif;color:#172033;margin:0;padding:32px}
  .brand{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #075c3b;padding-bottom:14px;margin-bottom:18px}
  .brand h1{margin:0;font-size:20px;color:#075c3b} .brand p{margin:2px 0 0;font-size:12px;color:#5d6979}
  h2{font-size:16px;margin:0 0 4px} .meta{font-size:12px;color:#5d6979;margin:0 0 16px}
  table{width:100%;border-collapse:collapse;font-size:12px} th{background:#eaf3ee;text-align:left;padding:8px;border-bottom:1px solid #cfe0d6}
  td{padding:8px;border-bottom:1px solid #e5ebe7;vertical-align:top} td.amt,th.amt{text-align:right;white-space:nowrap}
  .in{color:#08703f} .out{color:#b42318} .totals{margin-top:16px;display:flex;gap:24px;font-size:13px}
  .totals b{display:block;font-size:16px} .foot{margin-top:28px;font-size:11px;color:#5d6979;border-top:1px solid #e5ebe7;padding-top:10px}
  .receipt{max-width:460px;margin:0 auto} .receipt .big{font-size:30px;font-weight:800;margin:6px 0 14px}
  .row{display:flex;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px solid #e5ebe7;font-size:13px}
  .row span{color:#5d6979} .row b{text-align:right;word-break:break-word}
  @media print{body{padding:12px}}
`;

function openPrintWindow(title, bodyHtml) {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
      `<style>${PAGE_STYLE}</style></head><body>${bodyHtml}</body></html>`,
  );
  win.document.close();
  win.focus();
  // Give the window a moment to lay out before the print box opens.
  setTimeout(() => win.print(), 350);
  return true;
}

const brandHtml = (rightLine) => `
  <div class="brand">
    <div><h1>Exclusive Cooperative</h1><p>Exclusive (Oshodi/Isolo) Cooperative Multipurpose Society Limited</p></div>
    <div style="text-align:right;font-size:12px;color:#5d6979">${escapeHtml(rightLine)}</div>
  </div>`;

const footHtml = `<p class="foot">This document was produced from your Exclusive Cooperative account on ${escapeHtml(
  new Date().toLocaleString("en-NG"),
)}. For questions write to exclusivecooperative@gmail.com.</p>`;

/** Opens a printable statement. Returns false when the browser blocked the window. */
export function printStatement({ rows, from, to, member }) {
  const money = rows.reduce(
    (sum, tx) => {
      const amount = Number(tx.amount || 0);
      if (tx.direction === "debit") sum.out += amount;
      else sum.in += amount;
      return sum;
    },
    { in: 0, out: 0 },
  );

  const period =
    from || to
      ? `${from ? fmtDate(new Date(`${from}T00:00:00`)) : "Start"} to ${to ? fmtDate(new Date(`${to}T00:00:00`)) : "today"}`
      : "All transactions";

  const body = rows
    .map((tx) => {
      const d = dateOf(tx);
      return `<tr>
        <td>${escapeHtml(fmtDate(d))}<br><small>${escapeHtml(fmtTime(d))}</small></td>
        <td><b>${escapeHtml(tx.type)}</b><br><small>${escapeHtml(tx.description || "")}</small></td>
        <td>${escapeHtml(tx.status)}</td>
        <td class="amt ${tx.direction === "debit" ? "out" : "in"}">${escapeHtml(signed(tx))}</td>
      </tr>`;
    })
    .join("");

  return openPrintWindow(
    "Account statement",
    `${brandHtml(member?.fullName || "")}
     <h2>Account statement</h2>
     <p class="meta">${escapeHtml(member?.fullName || "")}${member?.email ? " · " + escapeHtml(member.email) : ""}<br>Period: ${escapeHtml(period)}</p>
     <table><thead><tr><th>Date</th><th>Description</th><th>Status</th><th class="amt">Amount</th></tr></thead>
     <tbody>${body || `<tr><td colspan="4">No transactions in this period.</td></tr>`}</tbody></table>
     <div class="totals"><div>Money in<b class="in">${escapeHtml(naira(money.in))}</b></div><div>Money out<b class="out">${escapeHtml(naira(money.out))}</b></div></div>
     ${footHtml}`,
  );
}

/** Opens a printable receipt for one transaction. */
export function printReceipt({ tx, member }) {
  const d = dateOf(tx);
  const row = (label, value) =>
    `<div class="row"><span>${escapeHtml(label)}</span><b>${escapeHtml(value || "—")}</b></div>`;

  return openPrintWindow(
    "Transaction receipt",
    `<div class="receipt">${brandHtml("Transaction receipt")}
      <div class="meta">${escapeHtml(tx.type)}</div>
      <div class="big ${tx.direction === "debit" ? "out" : "in"}">${escapeHtml(signed(tx))}</div>
      ${row("Status", tx.status)}
      ${row("Date", fmtDate(d))}
      ${row("Time", fmtTime(d))}
      ${row("Description", tx.description)}
      ${row("Reference", tx.reference)}
      ${row("Member", member?.fullName)}
      ${footHtml}</div>`,
  );
}
