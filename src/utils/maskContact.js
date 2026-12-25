const DOT = "•";

export function maskEmail(email) {
  const value = String(email ?? "").trim();
  if (!value) return "";

  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return DOT.repeat(5);

  const local = value.slice(0, at);
  const domain = value.slice(at + 1);

  let shown;
  if (local.length <= 3) shown = local.slice(0, 1) + DOT.repeat(5);
  else if (local.length <= 5) shown = local.slice(0, 2) + DOT.repeat(5);
  else shown = local.slice(0, 2) + DOT.repeat(5) + local.slice(-1);

  return `${shown}@${domain}`;
}

export function maskPhone(phone) {
  let digits = String(phone ?? "").replace(/\D/g, "");
  if (!digits) return "";

  if (digits.length === 13 && digits.startsWith("234")) digits = "0" + digits.slice(3);
  else if (digits.length === 10 && !digits.startsWith("0")) digits = "0" + digits;

  if (digits.length < 10) return DOT.repeat(4) + digits.slice(-3);

  return `${digits.slice(0, 4)}${DOT.repeat(3)}${digits.slice(-4)}`;
}
