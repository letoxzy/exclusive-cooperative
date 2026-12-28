import { useMemo, useState } from "react";
import { FaDownload, FaPrint } from "react-icons/fa";
import { useAuth } from "../context/AuthContext";
import { useT } from "../context/LanguageContext";
import { downloadCsv, filterByDate, printStatement } from "../utils/statement";

/** Pick a period, then download the transactions as CSV or print them (save as PDF). */
function StatementTools({ transactions }) {
  const { user } = useAuth();
  const { t } = useT();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [notice, setNotice] = useState("");

  const rows = useMemo(() => filterByDate(transactions, from, to), [transactions, from, to]);
  const today = new Date().toISOString().slice(0, 10);

  const run = (action) => {
    setNotice("");
    if (rows.length === 0) {
      setNotice(t("tx.no_in_range"));
      return;
    }
    if (action === "csv") {
      downloadCsv(rows, `statement-${from || "start"}-to-${to || today}.csv`);
    } else if (!printStatement({ rows, from, to, member: user })) {
      setNotice(t("tx.popup_blocked"));
    }
  };

  return (
    <section className="statement-tools" aria-label={t("tx.statement")}>
      <div className="statement-fields">
        <label>
          <span>{t("tx.from")}</span>
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          <span>{t("tx.to")}</span>
          <input type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <div className="statement-buttons">
        <button type="button" className="extra-btn ghost" onClick={() => run("csv")}>
          <FaDownload /> {t("tx.download_csv")}
        </button>
        <button type="button" className="extra-btn" onClick={() => run("print")}>
          <FaPrint /> {t("tx.print")}
        </button>
      </div>
      {notice && <p className="statement-notice">{notice}</p>}
    </section>
  );
}

export default StatementTools;
