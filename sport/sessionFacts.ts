import { rows, type Detail } from "./data";

export const raceSession = (session: string) =>
  session === "RACE" || session === "SPRINT";
export const qualifyingSession = (session: string) =>
  ["QUALIFYING", "SQ", "PQ", "Q1", "Q2"].includes(session);
/** Only the selected source session, never the RACE fastest-lap slice as a
 * substitute for practice/qualifying or vice versa. */
export function sessionTimingFields(
  detail: Detail | undefined,
  session: string,
) {
  const records = rows(detail?.results[session], "sessions");
  const phaseFields =
    qualifyingSession(session) &&
    records.some((x) => x.q1 != null || x.q2 != null || x.q3 != null);
  const timeFields = phaseFields
    ? [
        ...(records.some((x) => x.time != null)
          ? [{ key: "time", label: "来源时长" }]
          : []),
        { key: "q1", label: "Q1" },
        { key: "q2", label: "Q2" },
        { key: "q3", label: "Q3" },
      ]
    : [
        {
          key: "time",
          label: qualifyingSession(session)
            ? "已公布时长"
            : /^FP[1-4]$/.test(session) || session === "WU"
              ? "最佳圈时"
              : "来源时长",
        },
      ];
  return { records, fields: [...timeFields, { key: "gap", label: "差距" }] };
}
export function fastestRecords(detail: Detail | undefined, session: string) {
  return rows(
    session === "RACE"
      ? detail?.fast
      : session === "SPRINT"
        ? detail?.historicalExtras?.SPRINT?.fast
        : undefined,
    "fast",
  );
}
export function hasHistoricalReplay(
  detail: Detail | undefined,
  session: string,
) {
  const lead = detail?.historicalExtras?.[session]?.leading;
  return !!(lead && "rows" in lead && lead.rows.length);
}
