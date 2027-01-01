import type { Race } from "./data";
export function sessionTimestamp(d: string | null, t: string | null) {
  if (!d || !t) return null;
  const ms = Date.parse(d + "T" + t + ":00Z");
  return Number.isFinite(ms) ? ms : null;
}
export function bjDate(d: string | null, t: string | null) {
  if (!d) return null;
  const stamp = sessionTimestamp(d, t);
  if (stamp === null) return d;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(stamp);
  return ["year", "month", "day"]
    .map((k) => parts.find((p) => p.type === k)?.value)
    .join("-");
}
export function plannedNext(races: Race[], now: number) {
  return (
    races
      .filter((r) => !r.classified)
      .flatMap((r) =>
        r.sessions.flatMap((s) => {
          const at = sessionTimestamp(s[1], s[2]);
          return at !== null && at > now ? [{ race: r, session: s, at }] : [];
        }),
      )
      .sort((a, b) => a.at - b.at)[0] ?? null
  );
}
export function countdown(at: number, now: number) {
  const n = Math.max(0, Math.ceil((at - now) / 1000));
  return (
    Math.floor(n / 86400) +
    "天 " +
    [Math.floor((n % 86400) / 3600), Math.floor((n % 3600) / 60), n % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":")
  );
}
