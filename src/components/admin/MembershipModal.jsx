import { useState, useEffect } from "react";
import { useFlash } from "../../context/ToastContext.jsx";
import "../../styles/member-panel.css";
import { formatReapplyDate, reapplyState } from "../../utils/membershipStatus";

const STATES = ["Abia","Adamawa","Akwa Ibom","Anambra","Bauchi","Bayelsa","Benue","Borno","Cross River","Delta","Ebonyi","Edo","Ekiti","Enugu","FCT - Abuja","Gombe","Imo","Jigawa","Kaduna","Kano","Katsina","Kebbi","Kogi","Kwara","Lagos","Nasarawa","Niger","Ogun","Ondo","Osun","Oyo","Plateau","Rivers","Sokoto","Taraba","Yobe","Zamfara"];
const OPTIONS = {
  gender: ["Male", "Female"],
  maritalStatus: ["Single", "Married", "Other"],
  employmentStatus: ["Employed", "Self-Employed / Business Owner", "Other"],
  stateOfOrigin: STATES,
  frequency: ["Daily", "Weekly", "Monthly"],
  voluntarySavings: ["Yes", "No", "Maybe"],
  referralSource: ["Family/Relative", "Friend/Colleague", "Cooperative Member", "Instagram", "TikTok", "Facebook", "Other"],
  membershipCategory: ["Ordinary Member", "Associate Member", "Corporate/Institutional Member"],
  membershipType: ["interest-bearing", "interest-free"],
  kinRelationship: ["Father", "Mother", "Friend", "Other"],
  beneficiaryRelationship: ["Father", "Mother", "Sibling", "Son", "Daughter", "Other Relative"],
};
const OPTION_LABELS = { "interest-bearing": "Interest-Bearing", "interest-free": "Interest-Free" };

const FIELD_GROUPS = [
  {
    title: "Personal Information",
    fields: [
      ["fullName", "Full Name"],
      ["gender", "Gender"],
      ["phone", "Phone"],
      ["email", "Email"],
      ["whatsapp", "WhatsApp No."],
      ["dob", "Date of Birth", "date"],
      ["maritalStatus", "Marital Status"],
      ["employmentStatus", "Employment Status"],
      ["employmentOther", "Employment (Other)"],
      ["occupation", "Occupation"],
      ["lga", "LGA"],
      ["stateOfOrigin", "State of Origin"],
      ["address", "Residential Address", "textarea"],
    ],
  },
  {
    title: "Membership & Savings",
    fields: [
      ["frequency", "Preferred Frequency"],
      ["voluntarySavings", "Voluntary Savings"],
      ["referralSource", "How They Heard About Us"],
      ["proposedAmount", "Proposed Monthly Amount", "number"],
      ["startDate", "Expected Start Date", "date"],
      ["membershipCategory", "Membership Category"],
      ["membershipType", "Membership Type"],
    ],
  },
  {
    title: "Next of Kin",
    fields: [
      ["kinName", "Full Name"],
      ["kinPhone", "Phone"],
      ["kinAltPhone", "Alternative No."],
      ["kinEmail", "Email"],
      ["kinRelationship", "Relationship"],
      ["kinAddress", "Address", "textarea"],
    ],
  },
  {
    title: "Beneficiary / Nominee",
    fields: [
      ["beneficiaryName", "Full Name"],
      ["beneficiaryPhone", "Phone"],
      ["beneficiaryRelationship", "Relationship"],
      ["beneficiaryAddress", "Address", "textarea"],
    ],
  },
  {
    title: "Declaration",
    fields: [
      ["declarationName", "Applicant's Name"],
      ["declarationDate", "Date", "date"],
      ["declarationPhone", "Phone"],
    ],
  },
];

function MembershipModal({
  application,
  startInEditMode,
  onClose,
  onSave,
  onStatusChange,
  onAllowReapply,
  canReview,
}) {
  const [editing, setEditing] = useState(!!startInEditMode);
  const [form, setForm] = useState(application);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useFlash(error, "error");

  useEffect(() => {
    setForm(application);
    setEditing(!!startInEditMode);
    setError("");
  }, [application, startInEditMode]);

  if (!application) return null;

  const update = (field) => (e) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      await onSave(application._id, form);
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="mp-backdrop" onClick={saving ? undefined : onClose} />
      <div className="mp-panel mp-app-panel" role="dialog" aria-label="Membership application">
        <div className="modal-header">
          <div>
            <p className="eyebrow">
              {editing ? "Editing Application" : "Membership Application"}
            </p>
            <h2>{application.fullName}</h2>
            <span className={`status-badge ${application.status}`}>
              {application.status}
            </span>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-body">
          {application.status === "rejected" && (
            <div className="modal-review-note">
              <p>
                <strong>
                  Rejected
                  {application.rejectedAt
                    ? ` on ${formatReapplyDate(application.rejectedAt)}`
                    : ""}
                  .
                </strong>{" "}
                {application.rejectionReason || "No reason was recorded."}
              </p>
              <p className="muted">
                {
                  {
                    open: "The applicant can resubmit now.",
                    waiting: `The applicant can resubmit after ${
                      application.reapplyAfter ? formatReapplyDate(application.reapplyAfter) : ""
                    }.`,
                    final: "Final: the applicant cannot apply again.",
                    closed: "Closed: the applicant cannot resubmit unless you allow it.",
                  }[reapplyState(application)]
                }
              </p>
              {application.reapplyUnlockReason && (
                <p className="muted">
                  Reapplying allowed by the office: {application.reapplyUnlockReason}
                </p>
              )}
            </div>
          )}

          {application.status !== "rejected" &&
            application.rejectionHistory?.length > 0 && (
              <div className="modal-review-note">
                <p>
                  <strong>Rejected before:</strong>
                </p>
                {application.rejectionHistory.map((entry) => (
                  <p key={entry.rejectedAt}>
                    {formatReapplyDate(entry.rejectedAt)}: {entry.reason}
                  </p>
                ))}
              </div>
            )}

          {(application.passportPhotoUrl || application.signatureUrl) && (
            <div className="modal-photo-row">
              {application.passportPhotoUrl && (
                <a
                  href={application.passportPhotoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="modal-photo-block"
                >
                  <img src={application.passportPhotoUrl} alt="Passport" />
                  <span>Passport Photo</span>
                </a>
              )}
              {application.signatureUrl && (
                <a
                  href={application.signatureUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="modal-photo-block"
                >
                  <img src={application.signatureUrl} alt="Signature" />
                  <span>Signature</span>
                </a>
              )}
            </div>
          )}

          {FIELD_GROUPS.map((group) => (
            <section key={group.title} className="modal-section">
              <h3>{group.title}</h3>
              <div className="modal-grid">
                {group.fields.map(([key, label, type]) => (
                  <div key={key} className="modal-field">
                    <span className="modal-field-label">{label}</span>
                    {editing ? (
                      OPTIONS[key] ? (
                        <select value={form[key] || ""} onChange={update(key)}>
                          <option value="">Not set</option>
                          {form[key] && !OPTIONS[key].includes(form[key]) && (
                            <option value={form[key]}>{form[key]}</option>
                          )}
                          {OPTIONS[key].map((o) => (
                            <option key={o} value={o}>{OPTION_LABELS[o] || o}</option>
                          ))}
                        </select>
                      ) : type === "textarea" ? (
                        <textarea
                          rows={2}
                          value={form[key] || ""}
                          onChange={update(key)}
                        />
                      ) : (
                        <input
                          type={type || "text"}
                          value={form[key] || ""}
                          onChange={update(key)}
                        />
                      )
                    ) : (
                      <span className="modal-field-value">
                        {OPTION_LABELS[application[key]] || application[key] || <em className="muted">—</em>}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}

        </div>

        <div className="modal-footer">
          {editing ? (
            <>
              <button
                className="reject-btn"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                className="approve-btn"
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </>
          ) : (
            <>
              {application.status === "pending" && (
                <>
                  <button
                    className="reject-btn"
                    onClick={() => onStatusChange(application._id, "rejected")}
                  >
                    Reject
                  </button>
                  <button
                    className="approve-btn"
                    onClick={() => onStatusChange(application._id, "approved")}
                  >
                    Approve
                  </button>
                </>
              )}
              {canReview &&
                application.status === "rejected" &&
                reapplyState(application) !== "open" && (
                  <button
                    className="approve-btn"
                    onClick={() => onAllowReapply(application)}
                  >
                    Allow reapply
                  </button>
                )}
              <button
                className="admin-link-btn"
                onClick={() => setEditing(true)}
              >
                Update Details
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default MembershipModal;
