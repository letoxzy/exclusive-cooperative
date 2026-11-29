// Rules for rejecting a membership application and for whether the applicant
// may correct it and send it again.

export const MAX_WAIT_DAYS = 365;

/**
 * May this rejected applicant resubmit right now?
 * Applications rejected before this feature existed have no decision recorded,
 * so they stay closed until an admin opens them.
 */
export function isReapplyOpen(application, now = new Date()) {
  if (application?.status !== "rejected" || application.reapplyAllowed !== true) return false;
  return !application.reapplyAfter || new Date(application.reapplyAfter) <= now;
}

/**
 * An application first sent while no fee was charged stays free when it is
 * corrected and resubmitted.
 */
export const isFeeExempt = (application) =>
  Boolean(application) && application.feeStatus !== "paid";

const longDate = (date) =>
  new Date(date).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  });

/** Validates an admin's rejection: { error } or { fields }. */
export function buildMembershipRejection(
  { rejectionReason, reapply, reapplyAfterDays },
  now = new Date()
) {
  const reason = String(rejectionReason || "").trim();
  if (reason.length < 3) return { error: "Please give the applicant a reason for the rejection." };
  if (reason.length > 500) return { error: "The reason must be 500 characters or fewer." };

  if (!["now", "later", "never"].includes(reapply)) {
    return { error: "Choose whether the applicant can apply again." };
  }

  let reapplyAfter = null;
  if (reapply === "later") {
    const days = Number(reapplyAfterDays);
    if (!Number.isInteger(days) || days < 1 || days > MAX_WAIT_DAYS) {
      return { error: `Enter a waiting period from 1 to ${MAX_WAIT_DAYS} days.` };
    }
    reapplyAfter = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  }

  return {
    fields: {
      status: "rejected",
      rejectionReason: reason,
      reapplyAllowed: reapply !== "never",
      reapplyAfter,
      rejectedAt: now,
    },
  };
}

/** The message sent to the applicant. */
export function rejectionMessage(application, { refundListed = false, feeKept = false } = {}) {
  const reason = application.rejectionReason.replace(/[.\s]+$/, "");
  let next;
  if (!application.reapplyAllowed) {
    next = "You cannot apply again online. Please contact the cooperative office.";
  } else if (application.reapplyAfter) {
    next = `You can correct your application and resubmit it after ${longDate(application.reapplyAfter)}.`;
  } else {
    next = "Open the membership form to correct your application and resubmit it.";
  }
  const money = feeKept
    ? " Your membership fee still counts, so you will not pay again."
    : refundListed
      ? " Your membership fee has been listed for the cooperative office to refund."
      : "";
  return `Your membership application was not approved. Reason: ${reason}. ${next}${money}`;
}

/** What the applicant may see: admin identities and history stay private. */
export function applicantView(application) {
  if (!application) return null;
  const value = application.toObject ? application.toObject() : { ...application };
  value.canReapply = isReapplyOpen(value);
  delete value.rejectedBy;
  delete value.rejectionHistory;
  delete value.reapplyUnlockedBy;
  delete value.reapplyUnlockReason;
  return value;
}
