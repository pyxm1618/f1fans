import { type Race, tag } from "./data";
import { sessionTimestamp } from "./calendar";
import contract from "./forecastContract.json";
type GribEvidence = {
  element: string;
  level: string;
  refSeconds: number;
  validSeconds: number;
  forecastSeconds: number;
};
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
  grib?: GribEvidence;
  objectETag?: string;
};
type NoDataReceipt = Omit<Field, "value"> & {
  value: null;
  grib: GribEvidence;
  nodata: {
    declaredNoData: string;
    sample: string;
    method?: string;
    pixel?: number;
    line?: number;
  };
};
export type FieldStatus = {
  state:
    | "available"
    | "retained"
    | "temporary_error"
    | "not_returned"
    | "ambiguous_index"
    | "not_applicable"
    | "source_nodata";
  reason?: string;
  retryReason?: string;
  evidence?: NoDataReceipt;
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
  fieldStatus?: Record<string, FieldStatus>;
  revisionPending?: boolean;
  sourceRevision?: boolean;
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
const host = contract.host;
const variables: Record<
  string,
  { variable: string; level: string; unit: string; gribLevel: string }
> = contract.fields;
const fieldNames = Object.keys(variables);
const retryStates = new Set([
  "temporary_error",
  "not_returned",
  "ambiguous_index",
  "retained",
]);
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
/** Python's real cache check stamp has up to six fractional UTC digits.
 * Compare its browser clock to milliseconds, never loosen model times. */
function cacheInstant(value: unknown) {
  if (typeof value !== "string") return NaN;
  const m = /^(.*?)(\.\d{4,6})(Z|\+00:00)$/.exec(value);
  return utcInstant(m ? m[1] + m[2].slice(0, 4) + m[3] : value);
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
type Run = NonNullable<ReturnType<typeof modelRun>>;
function gribMatches(name: string, evidence: GribEvidence, run: Run) {
  const from = Math.floor(Math.max(0, run.lead - 1) / 6) * 6;
  if (
    !evidence ||
    evidence.level !== variables[name].gribLevel ||
    evidence.refSeconds !== run.issue / 1000 ||
    evidence.validSeconds !== run.valid / 1000
  )
    return false;
  if (name === "precipitation")
    return (
      run.lead > 0 &&
      ["APCP", "APCP" + String(run.lead - from).padStart(2, "0")].includes(
        evidence.element,
      ) &&
      [from * 3600, run.lead * 3600].includes(evidence.forecastSeconds)
    );
  return (
    evidence.element === variables[name].variable &&
    evidence.forecastSeconds === run.lead * 3600
  );
}
function nodataMatches(
  evidence: NoDataReceipt["nodata"],
  point?: { lon: number; lat: number },
) {
  if (
    !evidence ||
    typeof evidence.declaredNoData !== "string" ||
    typeof evidence.sample !== "string"
  )
    return false;
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  const declared = evidence.declaredNoData;
  const marker =
    declared.toLowerCase() === "nan" ||
    (numeric.test(declared.trim()) && Number.isFinite(Number(declared)));
  if (!marker) return false;
  if (evidence.method === "gdal_empty_band_at_valid_pixel") {
    if (
      !point ||
      evidence.sample !== "" ||
      !Number.isInteger(evidence.pixel) ||
      !Number.isInteger(evidence.line)
    )
      return false;
    const x = Math.floor(
        (point.lon - contract.geoTransform[0]) / contract.geoTransform[1],
      ),
      y = Math.floor(
        (point.lat - contract.geoTransform[3]) / contract.geoTransform[5],
      );
    return (
      x >= 0 &&
      x < contract.grid[0] &&
      y >= 0 &&
      y < contract.grid[1] &&
      x === evidence.pixel &&
      y === evidence.line
    );
  }
  const sample = evidence.sample;
  if (declared.toLowerCase() === "nan" && sample.toLowerCase() === "nan")
    return true;
  return (
    numeric.test(sample.trim()) &&
    Number.isFinite(Number(sample)) &&
    Number(declared) === Number(sample)
  );
}
function receiptMatches(
  name: string,
  f: Field | NoDataReceipt,
  run: Run,
  nodata = false,
  point?: { lon: number; lat: number },
) {
  const spec = variables[name];
  if (
    !f ||
    f.unit !== spec.unit ||
    f.httpStatus !== 206 ||
    !sha(f.sha256) ||
    f.sourceURL !== run.sourceURL ||
    !Array.isArray(f.grid) ||
    f.grid.length !== 2 ||
    !f.grid.every((v, i) => v === contract.grid[i]) ||
    !Array.isArray(f.geoTransform) ||
    f.geoTransform.length !== 6 ||
    !f.geoTransform.every(Number.isFinite) ||
    // This producer extracts the fixed global 0.25° GDAL geometry. Do not
    // silently accept a different grid for this cache contract.
    !f.geoTransform.every((v, i) => v === contract.geoTransform[i]) ||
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
    const from = lead > 0 ? Math.floor((lead - 1) / 6) * 6 : 0;
    // Independent accumulated interval, not an instantaneous model field.
    if (
      lead === 0 ||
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
  if (
    "objectETag" in f &&
    (typeof f.objectETag !== "string" ||
      !/^"[\x21\x23-\x7e]{1,128}"$/.test(f.objectETag))
  )
    return false;
  if ("grib" in f && !gribMatches(name, f.grib!, run)) return false;
  if (nodata)
    return (
      f.value === null &&
      "grib" in f &&
      "nodata" in f &&
      nodataMatches(f.nodata, point)
    );
  return (
    f.value !== null &&
    Number.isFinite(f.value) &&
    !("nodata" in f) &&
    (name !== "humidity" || (f.value >= 0 && f.value <= 100)) &&
    (name !== "precipitation" || f.value >= 0)
  );
}
const statusOf = (data: Data, key: string): FieldStatus =>
  data.fieldStatus?.[key] ?? {
    state: data.fields[key] ? "available" : "not_returned",
  };
function withWind(data: Data): Data {
  const u = data.fields.windU?.value,
    v = data.fields.windV?.value;
  return {
    ...data,
    windSpeedMps:
      u !== undefined && v !== undefined ? Math.hypot(u, v) : undefined,
    windFromDegrees:
      u !== undefined && v !== undefined && (u || v)
        ? ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360
        : null,
  };
}
function normalizedForecast(
  candidate: unknown,
  now: number,
): RaceForecast | null {
  const c = candidate as RaceForecast | null;
  if (
    !c ||
    typeof c !== "object" ||
    !c.data ||
    !Number.isInteger(c.year) ||
    !Number.isInteger(c.round) ||
    c.round < 1 ||
    typeof c.session !== "string" ||
    typeof c.layout !== "string" ||
    typeof c.release !== "string" ||
    c.release !== tag(c.year)
  )
    return null;
  const start = utcInstant(c.scheduledStartUTC),
    d = c.data;
  const issue = utcInstant(d.issuedUTC),
    valid = utcInstant(d.validUTC);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(now) ||
    start <= now ||
    !Number.isFinite(issue) ||
    !Number.isFinite(valid) ||
    issue > now ||
    now - issue > 24 * hour ||
    !d.point ||
    !Number.isFinite(d.point.lat) ||
    !Number.isFinite(d.point.lon) ||
    Math.abs(d.point.lat) > 90 ||
    Math.abs(d.point.lon) > 180 ||
    d.source !== contract.source ||
    d.indexStatus !== 200 ||
    !sha(d.indexSHA256) ||
    !d.fields ||
    typeof d.fields !== "object" ||
    Array.isArray(d.fields)
  )
    return null;
  const run = modelRun(issue, valid, start);
  if (!run || d.indexUrl !== run.sourceURL + ".idx") return null;
  const fields: Record<string, Field> = {},
    fieldStatus: Record<string, FieldStatus> = {};
  for (const name of fieldNames) {
    const f = d.fields[name],
      s = d.fieldStatus?.[name];
    if (name === "precipitation" && run.lead === 0) {
      fieldStatus[name] = {
        state: "not_applicable",
        reason: "no_accumulation_at_analysis",
      };
      continue;
    }
    if (f && receiptMatches(name, f, run)) {
      fields[name] = f;
      fieldStatus[name] =
        s?.state === "retained"
          ? {
              state: "retained",
              reason: String(s.reason ?? "field_recheck_pending").slice(0, 100),
            }
          : { state: "available" };
    } else if (
      !f &&
      s?.state === "source_nodata" &&
      s.evidence &&
      receiptMatches(name, s.evidence, run, true, d.point)
    ) {
      fieldStatus[name] = {
        state: "source_nodata",
        evidence: s.evidence,
        ...(s.retryReason
          ? { retryReason: String(s.retryReason).slice(0, 100) }
          : {}),
      };
    } else {
      const state =
        s && retryStates.has(s.state) && s.state !== "retained"
          ? s.state
          : f
            ? "temporary_error"
            : "not_returned";
      fieldStatus[name] = {
        state,
        reason: f
          ? "invalid_field_receipt"
          : String(s?.reason ?? "missing_verified_field").slice(0, 100),
      };
    }
  }
  const proofs = [
    ...Object.values(fields),
    ...Object.values(fieldStatus).flatMap((v) =>
      v.state === "source_nodata" && v.evidence ? [v.evidence] : [],
    ),
  ];
  if (
    new Set(proofs.map((p) => p.contentRange.split("/").at(-1))).size > 1 ||
    new Set(proofs.flatMap((p) => (p.objectETag ? [p.objectETag] : []))).size >
      1
  )
    return null;
  // Explicit model no-data is an actual source result; an unverified blank
  // receipt is not. A valid null-only revision must not resurrect an old value.
  if (
    !Object.keys(fields).length &&
    !Object.values(fieldStatus).some((s) => s.state === "source_nodata")
  )
    return null;
  return {
    ...c,
    scheduledStartUTC: new Date(start).toISOString(),
    data: withWind({
      ...d,
      issuedUTC: new Date(issue).toISOString(),
      validUTC: new Date(valid).toISOString(),
      fields,
      fieldStatus,
    }),
  };
}
/** Validate actual event identity and independently verified model fields
 * against the currently displayed calendar and its current source release. */
export function boundForecast(
  candidate: unknown,
  y: number,
  race: Race,
  session: string,
  now: number,
): RaceForecast | null {
  const c = normalizedForecast(candidate, now);
  const s = race.sessions.find((x) => x[0] === session);
  const start = sessionTimestamp(s?.[1] ?? null, s?.[2] ?? null);
  if (
    !c ||
    start === null ||
    race.classified ||
    !race.forecastCoordinate ||
    c.year !== y ||
    c.round !== race.round ||
    c.session !== session ||
    c.layout !== race.circuitLayoutId ||
    utcInstant(c.scheduledStartUTC) !== start ||
    c.data.point.lat !== race.forecastCoordinate[0] ||
    c.data.point.lon !== race.forecastCoordinate[1]
  )
    return null;
  return c;
}
function proof(data: Data, k: string): Field | NoDataReceipt | undefined {
  return (
    data.fields[k] ??
    (statusOf(data, k).state === "source_nodata"
      ? statusOf(data, k).evidence
      : undefined)
  );
}
function sameBinding(a: RaceForecast, b: RaceForecast) {
  return (
    a.year === b.year &&
    a.round === b.round &&
    a.session === b.session &&
    a.layout === b.layout &&
    a.release === b.release &&
    a.scheduledStartUTC === b.scheduledStartUTC &&
    a.data.point.lat === b.data.point.lat &&
    a.data.point.lon === b.data.point.lon
  );
}
/** Both candidates must already have passed exact validation. No cross-index
 * or cross-cycle union, and no omitted field can erase an earlier field of
 * the same index. A source-proven missing grid point is an explicit revision. */
function objectIdentity(data: Data) {
  const proofs = fieldNames.flatMap((k) => {
    const p = proof(data, k);
    return p ? [p] : [];
  });
  return {
    etag: proofs.find((p) => p.objectETag)?.objectETag,
    length: proofs[0]?.contentRange.split("/").at(-1),
  };
}
function pendingRevision(old: RaceForecast, reason: string): RaceForecast {
  const a = old.data,
    fieldStatus: Record<string, FieldStatus> = {};
  for (const k of fieldNames)
    fieldStatus[k] = a.fields[k]
      ? { state: "retained", reason }
      : statusOf(a, k).state === "source_nodata"
        ? { ...statusOf(a, k), retryReason: reason }
        : statusOf(a, k);
  return {
    ...old,
    data: withWind({ ...a, fieldStatus, revisionPending: true }),
  };
}
export function mergeForecastReceipts(
  old: RaceForecast | null,
  next: RaceForecast | null,
): RaceForecast | null {
  if (!old) return next;
  if (!next) return old;
  if (!sameBinding(old, next)) return next;
  const a = old.data,
    b = next.data;
  if (utcInstant(b.issuedUTC) < utcInstant(a.issuedUTC)) return old;
  if (
    a.issuedUTC !== b.issuedUTC ||
    a.validUTC !== b.validUTC ||
    a.indexUrl !== b.indexUrl
  )
    return next;
  const sameIndex = a.indexSHA256 === b.indexSHA256;
  const x = objectIdentity(a),
    y = objectIdentity(b);
  const overlap = fieldNames.flatMap((k) => {
    const p = proof(a, k),
      q = proof(b, k);
    return p && q ? [[p, q] as const] : [];
  });
  if (
    overlap.some(
      ([p, q]) =>
        p.sha256 === q.sha256 &&
        (p.value !== q.value ||
          JSON.stringify("nodata" in p ? p.nodata : null) !==
            JSON.stringify("nodata" in q ? q.nodata : null) ||
          (sameIndex && (p.idxLine !== q.idxLine || p.range !== q.range))),
    )
  )
    return pendingRevision(old, "same_bytes_conflicting_value");
  const revised =
    !!(x.etag && y.etag && x.etag !== y.etag) ||
    !!(x.length && y.length && x.length !== y.length) ||
    overlap.some(([p, q]) => p.sha256 !== q.sha256);
  if (revised) {
    if (x.etag && x.etag === y.etag)
      return pendingRevision(old, "conflicting_source_object");
    return { ...next, data: withWind({ ...b, sourceRevision: true }) };
  }
  if (!sameIndex) {
    if (fieldNames.every((k) => !proof(a, k) || proof(b, k)))
      return { ...next, data: withWind({ ...b, sourceRevision: true }) };
    return pendingRevision(old, "index_revision_incomplete");
  }
  if (!!x.etag !== !!y.etag && !overlap.length)
    return pendingRevision(old, "unconfirmed_source_object_identity");
  const fields: Record<string, Field> = {},
    fieldStatus: Record<string, FieldStatus> = {};
  for (const k of fieldNames) {
    const p = proof(a, k),
      q = proof(b, k),
      s = statusOf(b, k);
    if (q) {
      if (b.fields[k]) fields[k] = b.fields[k];
      fieldStatus[k] = s;
    } else if (p) {
      if (a.fields[k]) {
        fields[k] = a.fields[k];
        fieldStatus[k] = {
          state: "retained",
          reason: s.reason ?? "field_recheck_pending",
        };
      } else
        fieldStatus[k] = {
          ...statusOf(a, k),
          retryReason: s.reason ?? "field_recheck_pending",
        };
    } else fieldStatus[k] = s;
  }
  return { ...next, data: withWind({ ...b, fields, fieldStatus }) };
}
export type ForecastCache = {
  checkedUTC: string;
  entries: Record<string, unknown>;
  status?: Record<string, { state: string }>;
};
export function mergeForecastCaches(
  previous: ForecastCache | null,
  next: ForecastCache,
  now = Date.now(),
  binding?: { year: number; race: Race; session: string },
): ForecastCache {
  if (
    previous &&
    cacheInstant(previous.checkedUTC) > cacheInstant(next.checkedUTC)
  )
    return previous;
  const entries: Record<string, RaceForecast> = {};
  const keys = new Set([
    ...Object.keys(previous?.entries ?? {}),
    ...Object.keys(next.entries),
  ]);
  for (const key of keys) {
    const check = (v: unknown) => {
      const c =
        binding &&
        key === [binding.year, binding.race.round, binding.session].join("/")
          ? boundForecast(v, binding.year, binding.race, binding.session, now)
          : normalizedForecast(v, now);
      return c && [c.year, c.round, c.session].join("/") === key ? c : null;
    };
    const a = check(previous?.entries[key]),
      b = check(next.entries[key]);
    const merged = mergeForecastReceipts(a, b);
    if (merged) entries[key] = merged;
  }
  return { ...next, entries };
}
export async function readForecastCache(
  signal: AbortSignal,
): Promise<ForecastCache> {
  const r = await fetch("/sport/refresh/forecasts.json", {
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!r.ok) throw Error("cache unavailable");
  const body = await r.arrayBuffer();
  if (body.byteLength > 4_000_000) throw Error("oversized cache");
  const v = JSON.parse(new TextDecoder().decode(body));
  if (
    v.version !== 1 ||
    v.source !== "NOAA GFS" ||
    !Number.isFinite(cacheInstant(v.checkedUTC)) ||
    cacheInstant(v.checkedUTC) > Date.now() + 60_000 ||
    !v.entries ||
    typeof v.entries !== "object" ||
    Array.isArray(v.entries)
  )
    throw Error("bad cache");
  return v;
}
