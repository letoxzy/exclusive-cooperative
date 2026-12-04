import { useEffect, useMemo, useRef, useState } from "react";
import request, { API_ORIGIN } from "../../utils/api";
import "../../styles/member-panel.css";

const STATES = ["Abia","Adamawa","Akwa Ibom","Anambra","Bauchi","Bayelsa","Benue","Borno","Cross River","Delta","Ebonyi","Edo","Ekiti","Enugu","FCT - Abuja","Gombe","Imo","Jigawa","Kaduna","Kano","Katsina","Kebbi","Kogi","Kwara","Lagos","Nasarawa","Niger","Ogun","Ondo","Osun","Oyo","Plateau","Rivers","Sokoto","Taraba","Yobe","Zamfara"];

const TYPE_LABEL = { "interest-bearing": "Interest-Bearing", "interest-free": "Interest-Free" };

// kind: text | tel | email | date | number | select | textarea
const SECTIONS = [
  { title: "Personal", fields: [
    ["fullName", "Full name", "text"],
    ["gender", "Gender", "select", ["Male", "Female"]],
    ["dob", "Date of birth", "date"],
    ["maritalStatus", "Marital status", "select", ["Single", "Married", "Other"]],
    ["phone", "Phone", "tel"],
    ["whatsapp", "WhatsApp", "tel"],
    ["email", "Email", "email"],
    ["occupation", "Occupation", "text"],
    ["employmentStatus", "Employment status", "select", ["Employed", "Self-Employed / Business Owner", "Other"]],
    ["employmentOther", "Employment (other)", "text"],
    ["stateOfOrigin", "State", "select", STATES],
    ["lga", "LGA", "text"],
    ["address", "Address", "textarea"],
  ]},
  { title: "Membership and savings", fields: [
    ["membershipType", "Membership type", "select", ["interest-bearing", "interest-free"], TYPE_LABEL],
    ["membershipCategory", "Membership category", "select", ["Ordinary Member", "Associate Member", "Corporate/Institutional Member"]],
    ["frequency", "Preferred frequency", "select", ["Daily", "Weekly", "Monthly"]],
    ["proposedAmount", "Proposed monthly amount (₦)", "number"],
    ["voluntarySavings", "Voluntary savings", "select", ["Yes", "No", "Maybe"]],
    ["startDate", "Start date", "date"],
    ["referralSource", "How they heard of us", "select", ["Family/Relative", "Friend/Colleague", "Cooperative Member", "Instagram", "TikTok", "Facebook", "Other"]],
  ]},
  { title: "Next of kin", fields: [
    ["kinName", "Name", "text"],
    ["kinRelationship", "Relationship", "select", ["Father", "Mother", "Friend", "Other"]],
    ["kinPhone", "Phone", "tel"],
    ["kinAltPhone", "Alternative phone", "tel"],
    ["kinEmail", "Email", "email"],
    ["kinAddress", "Address", "textarea"],
  ]},
  { title: "Beneficiary", fields: [
    ["beneficiaryName", "Name", "text"],
    ["beneficiaryRelationship", "Relationship", "select", ["Father", "Mother", "Sibling", "Son", "Daughter", "Other Relative"]],
    ["beneficiaryPhone", "Phone", "tel"],
    ["beneficiaryAddress", "Address", "textarea"],
  ]},
  { title: "Declaration", fields: [
    ["declarationName", "Name", "text"],
    ["declarationDate", "Date", "date"],
    ["declarationPhone", "Phone", "tel"],
  ]},
];
const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields);

const dateValue = (v) => {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
};

function toForm(user = {}, membership = {}) {
  const base = { ...membership };
  base.fullName = membership?.fullName || user.fullName || "";
  base.email = membership?.email || user.email || "";
  base.phone = membership?.phone || user.phone || "";
  base.dob = dateValue(membership?.dob || user.dateOfBirth);
  base.startDate = dateValue(membership?.startDate);
  base.declarationDate = dateValue(membership?.declarationDate);
  base.membershipType = membership?.membershipType || user.membershipType || "interest-bearing";
  base.frequency = membership?.frequency || user.contributionFrequency || "";
  const out = {};
  for (const [key] of ALL_FIELDS) out[key] = base[key] ?? "";
  return out;
}

const photoSrc = (url) => (!url ? "" : /^https?:/i.test(url) ? url : `${API_ORIGIN}${url}`);
const show = (v, labels) => (v === "" || v == null ? "—" : labels?.[v] || String(v));

export default function MemberPanel({ member, canEdit, onClose, onSaved }) {
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("details");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  const [photo, setPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(""); setEditing(false); setTab("details"); setNotice(""); setRecord(null);
    request(`/admin/members/${member._id}/profile`)
      .then((data) => { if (!cancelled) { setRecord(data); setForm(toForm(data.user, data.membership)); } })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [member._id]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && (editing ? setEditing(false) : onClose());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, saving, onClose]);

  useEffect(() => () => photoPreview && URL.revokeObjectURL(photoPreview), [photoPreview]);

  const original = useMemo(() => toForm(record?.user, record?.membership), [record]);
  const changed = useMemo(
    () => ALL_FIELDS.filter(([k]) => String(form[k] ?? "") !== String(original[k] ?? "")).map(([k]) => k),
    [form, original]
  );
  const dirty = changed.length > 0 || !!photo;
  const labelOf = (k) => ALL_FIELDS.find((f) => f[0] === k)?.[1] || k;

  const currentPhoto = photoPreview || photoSrc(record?.membership?.passportPhotoUrl || record?.user?.avatarUrl);
  const name = form.fullName || member.fullName || "Member";
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Please choose an image file.");
    if (file.size > 10 * 1024 * 1024) return setError("The photo must be under 10 MB.");
    setError(""); setPhoto(file); setPhotoPreview(URL.createObjectURL(file));
  };

  const startEdit = () => { setForm(original); setPhoto(null); setPhotoPreview(""); setError(""); setNotice(""); setEditing(true); };
  const cancelEdit = () => { setEditing(false); setConfirming(false); setPhoto(null); setPhotoPreview(""); setForm(original); setError(""); };

  const save = async () => {
    setSaving(true); setError("");
    try {
      const body = new FormData();
      const data = {};
      changed.forEach((k) => { data[k] = form[k]; });
      body.append("data", JSON.stringify(data));
      if (photo) body.append("photo", photo);
      const updated = await request(`/admin/members/${member._id}/profile`, { method: "PATCH", body, isFormData: true });
      setRecord(updated); setForm(toForm(updated.user, updated.membership));
      setEditing(false); setConfirming(false); setPhoto(null); setPhotoPreview("");
      setNotice("Saved. The member's account and application record were both updated.");
      onSaved?.(updated.user, updated.membership);
    } catch (e) {
      setConfirming(false); setError(e.message);
    } finally { setSaving(false); }
  };

  const m = record?.membership;
  const u = record?.user;

  return (
    <>
      <div className="mp-backdrop" onClick={() => !saving && onClose()} />
      <aside className="mp-panel" role="dialog" aria-label={`${name} details`}>
        <header className="mp-head">
          <div className="mp-avatar">
            {currentPhoto ? <img src={currentPhoto} alt="" /> : <span>{initials}</span>}
            {editing && (
              <button type="button" className="mp-avatar-edit" onClick={() => fileRef.current?.click()}>Change photo</button>
            )}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
          </div>
          <div className="mp-title">
            <h3>{name}</h3>
            <p>{form.email || member.email}</p>
            <div className="mp-badges">
              <span className="mp-badge">{TYPE_LABEL[form.membershipType] || "Member"}</span>
              {form.frequency && <span className="mp-badge soft">{form.frequency}</span>}
              {u?.isBlocked && <span className="mp-badge bad">Blocked</span>}
            </div>
          </div>
          <button type="button" className="mp-x" onClick={onClose} aria-label="Close" disabled={saving}>×</button>
        </header>

        <nav className="mp-tabs">
          {[["details", "Details"], ["location", "Location"], ["money", "Savings and loans"]].map(([k, l]) => (
            <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
          ))}
        </nav>

        <div className="mp-body">
          {loading && <p className="mp-muted">Loading…</p>}
          {error && <p className="mp-error" role="alert">{error}</p>}
          {notice && !editing && tab === "details" && <p className="mp-ok">{notice}</p>}
          {!loading && record && !m && tab === "details" && (
            <p className="mp-muted">This member has no application record, so only the account details are shown.</p>
          )}

          {!loading && record && tab === "details" && (
            <>
              {editing && <p className="mp-hint">Editing. Changed fields are highlighted. Nothing is saved until you confirm.</p>}
              {SECTIONS.map((section) => (
                <section key={section.title} className="mp-section">
                  <h4>{section.title}</h4>
                  <div className="mp-grid">
                    {section.fields
                      .filter(([k]) => k !== "employmentOther" || form.employmentStatus === "Other" || form.employmentOther)
                      .map(([key, label, kind, options, labels]) => {
                        const isChanged = editing && changed.includes(key);
                        return (
                          <div key={key} className={`mp-field${kind === "textarea" ? " wide" : ""}${isChanged ? " changed" : ""}`}>
                            <label htmlFor={`mp-${key}`}>{label}</label>
                            {!editing ? (
                              <div className="mp-value">{show(form[key], labels)}</div>
                            ) : kind === "select" ? (
                              <select id={`mp-${key}`} value={form[key]} onChange={set(key)}>
                                <option value="">Not set</option>
                                {form[key] && !options.includes(form[key]) && <option value={form[key]}>{form[key]}</option>}
                                {options.map((o) => <option key={o} value={o}>{labels?.[o] || o}</option>)}
                              </select>
                            ) : kind === "textarea" ? (
                              <textarea id={`mp-${key}`} rows={2} value={form[key]} onChange={set(key)} />
                            ) : (
                              <input id={`mp-${key}`} type={kind} value={form[key]} onChange={set(key)} min={kind === "number" ? 0 : undefined} />
                            )}
                          </div>
                        );
                      })}
                  </div>
                </section>
              ))}
              {record.membership?.signatureUrl && (
                <section className="mp-section">
                  <h4>Signature</h4>
                  <img className="mp-sign" src={photoSrc(record.membership.signatureUrl)} alt="Member signature" />
                </section>
              )}
            </>
          )}

          {!loading && record && tab === "location" && (
            <LocationTab address={form.address} state={form.stateOfOrigin} lga={form.lga} onEditAddress={canEdit ? () => { setTab("details"); if (!editing) startEdit(); } : null} />
          )}

          {!loading && record && tab === "money" && (
            <section className="mp-section">
              <div className="mp-grid">
                <Stat label="Savings balance" value={`₦${Number(u?.savingsBalance || 0).toLocaleString()}`} />
                <Stat label="Shareholding" value={`₦${Number(u?.shareholding || 0).toLocaleString()}`} />
                <Stat label="Reserved for withdrawal" value={`₦${Number(u?.withdrawalReserved || 0).toLocaleString()}`} />
                <Stat label="Loan eligible" value={u?.isLoanEligible ? "Yes" : "No"} />
                <Stat label="Approved member" value={u?.isApprovedMember ? "Yes" : "No"} />
                <Stat label="Joined" value={u?.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"} />
              </div>
              <p className="mp-muted">Balances are changed through savings, loans and withdrawals, not here, so the ledger always adds up.</p>
            </section>
          )}
        </div>

        {tab === "details" && !loading && record && (
          <footer className="mp-foot">
            {!editing ? (
              canEdit ? <button type="button" className="mp-btn primary" onClick={startEdit}>Edit member</button>
                : <span className="mp-muted">You can view this member but not edit.</span>
            ) : (
              <>
                <span className="mp-count">{dirty ? `${changed.length + (photo ? 1 : 0)} change${changed.length + (photo ? 1 : 0) === 1 ? "" : "s"}` : "No changes yet"}</span>
                <button type="button" className="mp-btn" onClick={cancelEdit} disabled={saving}>Cancel</button>
                <button type="button" className="mp-btn primary" disabled={!dirty || saving} onClick={() => setConfirming(true)}>Save changes</button>
              </>
            )}
          </footer>
        )}

        {confirming && (
          <div className="mp-confirm" role="alertdialog">
            <div className="mp-confirm-box">
              <h4>Save these changes?</h4>
              <ul>
                {photo && <li><strong>Profile photo</strong>: new photo</li>}
                {changed.map((k) => (
                  <li key={k}><strong>{labelOf(k)}</strong>: {show(original[k], ALL_FIELDS.find((f) => f[0] === k)?.[4])} → {show(form[k], ALL_FIELDS.find((f) => f[0] === k)?.[4])}</li>
                ))}
              </ul>
              <p className="mp-muted">This is recorded in the audit log under your name.</p>
              <div className="mp-confirm-actions">
                <button type="button" className="mp-btn" onClick={() => setConfirming(false)} disabled={saving}>Back</button>
                <button type="button" className="mp-btn primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Confirm and save"}</button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}

function Stat({ label, value }) {
  return <div className="mp-field"><label>{label}</label><div className="mp-value strong">{value}</div></div>;
}

/* Map from the typed address using OpenStreetMap. No key and no extra package. */
function LocationTab({ address, state, lga, onEditAddress }) {
  const [status, setStatus] = useState("idle");
  const [point, setPoint] = useState(null);
  const [label, setLabel] = useState("");

  const queries = useMemo(() => {
    const st = (state || "").replace(/^FCT - /, "");
    return [
      [address, lga, st, "Nigeria"].filter(Boolean).join(", "),
      [lga, st, "Nigeria"].filter(Boolean).join(", "),
    ].filter((q, i, a) => q && q !== "Nigeria" && a.indexOf(q) === i);
  }, [address, state, lga]);

  useEffect(() => {
    let cancelled = false;
    setPoint(null); setLabel("");
    if (!queries.length) { setStatus("empty"); return; }
    setStatus("loading");
    (async () => {
      try {
        for (let i = 0; i < queries.length; i++) {
          const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ng&q=${encodeURIComponent(queries[i])}`, { headers: { Accept: "application/json" } });
          const rows = await r.json();
          if (cancelled) return;
          if (rows?.[0]) { setPoint({ lat: +rows[0].lat, lon: +rows[0].lon, exact: i === 0 }); setLabel(rows[0].display_name); setStatus("found"); return; }
        }
        if (!cancelled) setStatus("none");
      } catch { if (!cancelled) setStatus("error"); }
    })();
    return () => { cancelled = true; };
  }, [queries]);

  const full = queries[0] || "";
  const gmaps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(full)}`;
  const d = point ? (point.exact ? 0.004 : 0.05) : 0;

  return (
    <section className="mp-section">
      <h4>Where the member says they live</h4>
      <p className="mp-addr">{full || "No address on file"}</p>
      {status === "loading" && <div className="mp-map mp-map-msg">Finding this address…</div>}
      {status === "found" && (
        <>
          <iframe
            className="mp-map"
            title="Member location map"
            loading="lazy"
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${point.lon - d},${point.lat - d},${point.lon + d},${point.lat + d}&layer=mapnik&marker=${point.lat},${point.lon}`}
          />
          <p className={point.exact ? "mp-ok" : "mp-warn"}>
            {point.exact ? "Matched the full address." : "Only the area (LGA and state) could be found, so the pin is approximate. The street may be wrong or spelled differently."}
          </p>
          <p className="mp-muted small">Closest match: {label}</p>
        </>
      )}
      {status === "none" && <div className="mp-map mp-map-msg">This address could not be found. It may be misspelled.</div>}
      {status === "error" && <div className="mp-map mp-map-msg">The map could not load. Check the connection.</div>}
      {status === "empty" && <div className="mp-map mp-map-msg">Add the member's address, LGA and state to see the map.</div>}
      <div className="mp-loc-actions">
        {full && <a className="mp-btn" href={gmaps} target="_blank" rel="noreferrer">Open in Google Maps</a>}
        {onEditAddress && <button type="button" className="mp-btn" onClick={onEditAddress}>Correct the address</button>}
      </div>
    </section>
  );
}
