// How a rejected membership application stands, in words.

export const formatReapplyDate = (value) =>
  new Date(value).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

const isWaiting = (application) =>
  Boolean(application.reapplyAfter) && new Date(application.reapplyAfter) > new Date();

/** "open" | "waiting" | "final" | "closed" (rejected before reasons existed) */
export function reapplyState(application) {
  if (application?.reapplyAllowed === true) return isWaiting(application) ? "waiting" : "open";
  return application?.reapplyAllowed === false ? "final" : "closed";
}

export function nextStepText(application) {
  switch (reapplyState(application)) {
    case "open":
      return "You can correct your application and resubmit it now.";
    case "waiting":
      return `You can correct and resubmit your application after ${formatReapplyDate(application.reapplyAfter)}.`;
    case "final":
      return "You cannot apply again online. Please contact the cooperative office.";
    default:
      return "Contact the cooperative for details.";
  }
}
