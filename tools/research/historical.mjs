/** Anonymous, deliberately offline by default. Never imported by the website.
 * Strict historical probe, one small sample per explicit request, no media handling.
 * No access tokens or realtime paths. Each answer is a whitelisted fact projection.
 */
const fields = {
  sessions: "session_key session_name date_start date_end meeting_key",
  meetings: "meeting_key meeting_name year date_start",
  drivers: "session_key driver_number name_acronym team_name",
  championship_drivers: "session_key driver_number points_start points_current",
  championship_teams: "session_key team_name points_start points_current",
  session_result:
    "session_key driver_number position dnf dns dsq duration gaps_to_leader number_of_laps",
  starting_grid: "session_key driver_number position lap_duration",
  laps: "session_key driver_number date_start lap_number lap_duration duration_sector_1 duration_sector_2 duration_sector_3 is_pit_out_lap",
  position: "session_key driver_number position date",
  intervals: "session_key driver_number date gap_to_leader interval",
  location: "session_key driver_number date x y z",
  car_data:
    "session_key driver_number date speed throttle brake n_gear rpm drs",
  weather:
    "session_key date air_temperature track_temperature wind_speed wind_direction rainfall humidity pressure",
  stints:
    "session_key driver_number stint_number lap_start lap_end compound tyre_age_at_start",
  pit: "session_key driver_number date lap_number lane_duration stop_duration pit_duration",
  race_control:
    "session_key driver_number date category flag scope sector lap_number",
  overtakes:
    "session_key date position overtaking_driver_number overtaken_driver_number",
  team_radio: "session_key driver_number date",
};
export const endpoints = Object.keys(fields);
export function normalize(kind, input, key = 11436) {
  if (!Object.hasOwn(fields, kind) || !Array.isArray(input))
    throw Error("Unsupported or malformed response");
  return input
    .filter(
      (r) =>
        r &&
        typeof r === "object" &&
        (kind === "meetings" ? r.meeting_key === 1302 : r.session_key === key),
    )
    .map((row) =>
      Object.fromEntries(
        fields[kind].split(" ").map((f) => [f, row[f] ?? null]),
      ),
    );
}
export async function probe(kind, fetcher = fetch) {
  if (!Object.hasOwn(fields, kind)) throw Error("Unknown endpoint");
  const q = new URLSearchParams(
    kind === "meetings" ? { meeting_key: "1302" } : { session_key: "11436" },
  );
  if (kind === "laps") {
    q.set("driver_number", "3");
    q.set("lap_number", "5");
  }
  if (["location", "car_data", "intervals", "position"].includes(kind)) {
    q.set("driver_number", "3");
    q.set("date>", "2026-12-06T13:10:00");
    q.set("date<", "2026-12-06T13:10:10");
  }
  const url = "https://api.openf1.org/v1/" + kind + "?" + q;
  const res = await fetcher(url, {
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  if (!res.ok)
    return {
      status: res.status,
      url,
      rows: [],
      retryAfter: res.headers.get("retry-after"),
    };
  const rows = normalize(kind, await res.json());
  return {
    status: res.status,
    url,
    count: rows.length,
    rows: rows.slice(0, 3),
  };
}
if (process.argv[1]?.endsWith("/historical.mjs")) {
  if (
    process.argv[2] !== "--historical-research" ||
    !endpoints.includes(process.argv[3])
  )
    throw Error("Explicit isolated historical research only");
  console.log(JSON.stringify(await probe(process.argv[3])));
}
