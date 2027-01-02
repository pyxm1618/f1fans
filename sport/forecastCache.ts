import { type Race, tag } from "./data";
import { sessionTimestamp } from "./calendar";
type Field = {
  value: number;
  unit: string;
  httpStatus: number;
  sha256: string;
  sourceURL: string;
  idxLine: string;
  range: string;
  contentRange: string;
  grid: number[];
  geoTransform: number[];
  accumulationStartUTC?: string;
};
type Data = {
  issuedUTC: string;
  validUTC: string;
  point: { lat: number; lon: number };
  source: string;
  indexStatus: number;
  indexUrl: string;
  indexSHA256: string;
  fields: Record<string, Field>;
  windSpeedMps?: number;
  windFromDegrees?: number | null;
};
export type RaceForecast = {
  year: number;
  round: number;
  session: string;
  layout: string;
  release: string;
  scheduledStartUTC: string;
  data: Data;
};
const hour = 3600_000;
const host = "https://noaa-gfs-bdp-pds.s3.amazonaws.com";
const variables: Record<
  string,
  { variable: string; level: string; unit: string }
> = {
  temperature: { variable: "TMP", level: "2 m above ground", unit: "[C]" },
  humidity: { variable: "RH", level: "2 m above ground", unit: "[%]" },
  windU: { variable: "UGRD", level: "10 m above ground", unit: "[m/s]" },
  windV: { variable: "VGRD", level: "10 m above ground", unit: "[m/s]" },
  precipitation: { variable: "APCP", level: "surface", unit: "[kg/(m^2)]" },
};
function utcInstant(value: unknown) {
  if (typeof value !== "string") return NaN;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|\+00:00)$/.exec(
      value,
    );
  if (!m) return NaN;
  const parsed = Date.parse(value),
    t = new Date(parsed);
  if (
    !Number.isFinite(parsed) ||
    t.getUTCFullYear() !== Number(m[1]) ||
    t.getUTCMonth() + 1 !== Number(m[2]) ||
    t.getUTCDate() !== Number(m[3]) ||
    t.getUTCHours() !== Number(m[4]) ||
    t.getUTCMinutes() !== Number(m[5]) ||
    t.getUTCSeconds() !== Number(m[6] ?? 0)
  )
    return NaN;
  return parsed;
}
function modelRun(issue: number, valid: number, target: number) {
  const t = new Date(issue),
    lead = (valid - issue) / hour;
  if (
    ![0, 6, 12, 18].includes(t.getUTCHours()) ||
    t.getUTCMinutes() !== 0 ||
    t.getUTCSeconds() !== 0 ||
    t.getUTCMilliseconds() !== 0 ||
    !Number.isInteger(lead) ||
    lead < 0 ||
    lead > 384 ||
    (lead > 120 && lead % 3 !== 0)
  )
    return null;
  // Same nearest supported model-valid hour as the bounded producer. Ties
  // choose the earlier hour. Prevent a different receipt within the tolerance
  // from masquerading as the selected race's expected forecast step.
  let closest = 0,
    best = Infinity;
  for (let h = 0; h <= 384; h++)
    if (h <= 120 || h % 3 === 0) {
      const distance = Math.abs(issue + h * hour - target);
      if (distance < best) {
        best = distance;
        closest = h;
      }
    }
  if (lead !== closest || best > 90 * 60_000) return null;
  const stamp = t.toISOString(),
    day = stamp.slice(0, 10).replaceAll("-", ""),
    cycle = stamp.slice(11, 13);
  const sourceURL =
    host +
    "/gfs." +
    day +
    "/" +
    cycle +
    "/atmos/gfs.t" +
    cycle +
    "z.pgrb2.0p25.f" +
    String(lead).padStart(3, "0");
  return { issue, valid, lead, cycleKey: day + cycle, sourceURL };
}
function sha(v: unknown) {
  return typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
}
function decimal(v: string) {
  return /^\d+$/.test(v) && Number.isSafeInteger(Number(v));
}
function receiptMatches(
  name: string,
  f: Field,
  run: NonNullable<ReturnType<typeof modelRun>>,
) {
  const spec = variables[name];
  if (
    !f ||
    !Number.isFinite(f.value) ||
    f.unit !== spec.unit ||
    f.httpStatus !== 206 ||
    !sha(f.sha256) ||
    f.sourceURL !== run.sourceURL ||
    !Array.isArray(f.grid) ||
    f.grid.length !== 2 ||
    f.grid[0] !== 1440 ||
    f.grid[1] !== 721 ||
    !Array.isArray(f.geoTransform) ||
    f.geoTransform.length !== 6 ||
    !f.geoTransform.every(Number.isFinite) ||
    // This producer extracts the fixed global 0.25° GDAL geometry. Do not
    // silently accept a different grid for this cache contract.
    !f.geoTransform.every(
      (v, i) => v === [-180.125, 0.25, 0, 90.125, 0, -0.25][i],
    ) ||
    typeof f.idxLine !== "string" ||
    typeof f.range !== "string" ||
    typeof f.contentRange !== "string"
  )
    return false;
  const cols = f.idxLine.split(":");
  if (
    cols.length !== 7 ||
    cols[6] !== "" ||
    !decimal(cols[0]) ||
    Number(cols[0]) < 1 ||
    !decimal(cols[1]) ||
    cols[2] !== "d=" + run.cycleKey ||
    cols[3] !== spec.variable ||
    cols[4] !== spec.level
  )
    return false;
  const lead = run.lead;
  if (name === "precipitation") {
    const from = Math.max(0, lead - 6);
    // Independent accumulated interval, not an instantaneous model field.
    if (
      lead === 0 ||
      f.value < 0 ||
      cols[5] !== from + "-" + lead + " hour acc fcst" ||
      utcInstant(f.accumulationStartUTC) !== run.issue + from * hour ||
      run.valid - (run.issue + from * hour) <= 0
    )
      return false;
  } else {
    if (cols[5] !== lead + " hour fcst" && !(lead === 0 && cols[5] === "anl"))
      return false;
    if (f.accumulationStartUTC !== undefined) return false;
  }
  const indexOffset = Number(cols[1]),
    request = /^bytes=(\d+)-(\d+)$/.exec(f.range),
    reply = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(f.contentRange);
  if (
    !request ||
    !reply ||
    ![request[1], request[2], reply[1], reply[2], reply[3]].every(decimal)
  )
    return false;
  const a = Number(request[1]),
    b = Number(request[2]),
    total = Number(reply[3]);
  if (
    a !== indexOffset ||
    Number(reply[1]) !== a ||
    Number(reply[2]) !== b ||
    b < a ||
    b - a + 1 > 2_000_000 ||
    total <= b
  )
    return false;
  if (name === "humidity" && (f.value < 0 || f.value > 100)) return false;
  return true;
}
/** Accept only race-bound, reviewed local NOAA cache receipts. The field
 * source path, index origin, cycle, exact model step, range and field layer
 * must agree with the outer times. Does not re-fetch the source bytes in the
 * browser; original digest/HTTP/GDAL verification is by the offline producer.
 */
export function boundForecast(
  candidate: unknown,
  y: number,
  race: Race,
  session: string,
  now: number,
): RaceForecast | null {
  const c = candidate as RaceForecast | null;
  const s = race.sessions.find((x) => x[0] === session);
  const start = sessionTimestamp(s?.[1] ?? null, s?.[2] ?? null);
  if (
    !c ||
    typeof c !== "object" ||
    !c.data ||
    start === null ||
    race.classified ||
    !race.forecastCoordinate ||
    !Number.isFinite(now) ||
    start <= now ||
    c.year !== y ||
    c.round !== race.round ||
    c.session !== session ||
    c.layout !== race.circuitLayoutId ||
    c.release !== tag(y) ||
    utcInstant(c.scheduledStartUTC) !== start
  )
    return null;
  const d = c.data,
    issue = utcInstant(d.issuedUTC),
    valid = utcInstant(d.validUTC);
  if (
    !Number.isFinite(issue) ||
    !Number.isFinite(valid) ||
    issue > now ||
    now - issue > 24 * hour ||
    valid < issue ||
    valid - issue > 384 * hour ||
    Math.abs(valid - start) > 90 * 60_000 ||
    !d.point ||
    d.point.lat !== race.forecastCoordinate[0] ||
    d.point.lon !== race.forecastCoordinate[1] ||
    d.source !== "https://registry.opendata.aws/noaa-gfs-bdp-pds/" ||
    d.indexStatus !== 200 ||
    !sha(d.indexSHA256) ||
    !d.fields ||
    typeof d.fields !== "object" ||
    Array.isArray(d.fields)
  )
    return null;
  const run = modelRun(issue, valid, start);
  if (!run || d.indexUrl !== run.sourceURL + ".idx") return null;
  const cleanFields: Record<string, Field> = {};
  for (const [name, f] of Object.entries(d.fields)) {
    if (!Object.hasOwn(variables, name) || !receiptMatches(name, f, run))
      continue;
    cleanFields[name] = f;
  }
  if (!Object.keys(cleanFields).length) return null;
  const u = cleanFields.windU?.value,
    v = cleanFields.windV?.value;
  return {
    ...c,
    data: {
      ...d,
      fields: cleanFields,
      windSpeedMps:
        u !== undefined && v !== undefined ? Math.hypot(u, v) : undefined,
      windFromDegrees:
        u !== undefined && v !== undefined && (u || v)
          ? ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360
          : null,
    },
  };
}
