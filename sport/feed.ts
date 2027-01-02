/* Rights are configured at build time, never by URL, local storage or response metadata.
 * No licensed feed installed in the public release. This interface is used unchanged
 * for an independently supplied, normalized session fixture in test/contract mode.
 */
import {
  exchangeCars,
  controlScope,
  validPitCoverage,
  type PitCoverage,
  type Frame,
  type Observation,
} from "./analysis";
/** Source clock values must represent actual valid instants, never a dummy
 * numeric fallback. Replay may come from a sealed historical snapshot. */
export function feedMoment(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isFinite(new Date(value).getTime())
  );
}
export interface FineFeed {
  key: string;
  mode: "replay" | "live";
  frames: Frame[];
  asOf: number;
  source: string;
  // Optional, evidence-backed completeness for actual pit events from the
  // same car's session start; absence never implies zero cumulative stops.
  pitCoverage?: PitCoverage[];
}
export type Grant = {
  key: string;
  region: "CN";
  from: number;
  expires: number;
  scope: "licensed-public" | "isolated-test";
  reference: string;
};
const approved: Readonly<Record<string, Grant>> = Object.freeze({});
const transfers: Readonly<Record<string, FineFeed>> = Object.freeze({}); // Only retained, approved transfer receipts belong here.
export function publishedFeed(key: string, now = Date.now()): FineFeed | null {
  const g = approved[key],
    data = transfers[key];
  return g && data ? bindFeed(data, key, g, "licensed-public", now) : null;
}
const INSTRUMENTS: Record<string, string[]> = {
  position: ["place", "lap"],
  intervals: ["ahead", "leader"],
  location: ["x", "y"],
  telemetry: ["speed", "throttle", "brake", "gear", "rpm", "drs"],
  weather: [
    "airC",
    "trackC",
    "wind",
    "direction",
    "pressure",
    "humidity",
    "rain",
  ],
  stint: ["compound", "startLap", "endLap", "ageAtStart"],
  pit: ["lap", "laneSec", "stationarySec"],
  control: ["category", "flag", "scope", "sector", "lap"],
  exchange: ["exchangeFrom", "exchangeTo", "exchangePosition", "cause"],
  lap: [
    "lap",
    "seconds",
    "s1",
    "s2",
    "s3",
    "compound",
    "age",
    "stint",
    "flag",
    "deleted",
    "inPit",
    "outPit",
    "traffic",
  ],
  lineSample: ["layout", "distance", "speed"],
  radio: ["count"],
  upgrade: ["system", "count"],
  penalty: ["decision", "status", "expires"],
};
export function bindFeed(
  raw: FineFeed,
  key: string,
  grant: Grant | null,
  context: "isolated-test" | "licensed-public",
  now: number,
): FineFeed | null {
  if (
    !grant ||
    grant.key !== key ||
    grant.region !== "CN" ||
    !grant.reference ||
    !Number.isFinite(now) ||
    !(grant.from <= now && now < grant.expires) ||
    grant.scope !== context ||
    raw.key !== key ||
    !raw.source ||
    !Array.isArray(raw.frames) ||
    !["replay", "live"].includes(raw.mode) ||
    !feedMoment(raw.asOf) ||
    (raw.mode === "live" && raw.asOf > now) ||
    raw.frames.length > 20000
  )
    return null;
  if (context === "licensed-public" && approved[key] !== grant) return null;
  const frames: Frame[] = [];
  for (const f of raw.frames) {
    if (
      !f ||
      typeof f.car !== "string" ||
      f.car.length > 20 ||
      !f.values ||
      typeof f.values !== "object" ||
      f.session !== key ||
      !feedMoment(f.stamp) ||
      f.stamp > raw.asOf ||
      !Object.hasOwn(INSTRUMENTS, f.type)
    )
      return null;
    const fields = INSTRUMENTS[f.type];
    const vals: Frame["values"] = {};
    for (const k of fields) {
      const v = f.values[k];
      if (v == null) {
        vals[k] = null;
        continue;
      }
      if (
        (typeof v === "number" && !Number.isFinite(v)) ||
        typeof v === "object" ||
        (typeof v === "string" &&
          (v.length > 80 || /https?:|\/\/|<|>/i.test(v)))
      )
        return null;
      vals[k] = v;
    }
    let car = f.car;
    if (f.type === "control") {
      vals.scope = controlScope(vals.scope);
      for (const k of ["sector", "lap"]) {
        const v = vals[k];
        if (typeof v !== "number" || !Number.isSafeInteger(v) || v <= 0)
          vals[k] = null;
      }
      if (!/^\d{1,3}$/.test(car)) car = "";
    }
    if (f.type === "exchange") {
      const pair = exchangeCars({ ...f, values: vals });
      if (pair.length !== 2 || (car && car !== pair[0])) return null;
      car = pair[0];
    }
    frames.push({
      session: key,
      stamp: f.stamp,
      car,
      type: f.type,
      values: vals,
    });
  }
  return {
    key,
    mode: raw.mode,
    source: raw.source,
    asOf: raw.asOf,
    frames: frames.sort((a, b) => a.stamp - b.stamp),
    pitCoverage:
      Array.isArray(raw.pitCoverage) && raw.pitCoverage.length <= 1000
        ? raw.pitCoverage
            .filter((c) => validPitCoverage(c, key, raw.asOf))
            .map((c) => ({
              session: c.session,
              car: c.car,
              fromSessionStart: true,
              start: c.start,
              through: c.through,
            }))
        : [],
  };
}
/** Strict projection from already rights-bound same-session transfers. Missing flags stay unknown; never fill using a neighbouring lap. */
export function paceSamples(feed: FineFeed | null, key: string) {
  const laps: Observation[] = [],
    geometryByCar: Record<string, { layout: string; d: number; v: number }[]> =
      Object.create(null);
  const n = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const t = (v: unknown) => (typeof v === "string" ? v : null);
  const b = (v: unknown) => (typeof v === "boolean" ? v : null);
  const cars = new Set<string>();
  if (feed?.key === key)
    for (const f of feed.frames) {
      if (f.session !== key || !f.car || f.stamp > feed.asOf) continue;
      const r = f.values;
      if (f.type === "lap") {
        cars.add(f.car);
        laps.push({
          car: f.car,
          session: key,
          lap: n(r.lap) ?? 0,
          sec: n(r.seconds),
          compound: t(r.compound),
          age: n(r.age),
          stint: n(r.stint),
          flag: t(r.flag),
          deleted: b(r.deleted),
          inPit: b(r.inPit),
          outPit: b(r.outPit),
          traffic: n(r.traffic),
          s1: n(r.s1),
          s2: n(r.s2),
          s3: n(r.s3),
          completedAt:
            n(r.seconds) !== null && Number(r.seconds) > 0 ? f.stamp : null,
        });
      }
      if (
        f.type === "lineSample" &&
        t(r.layout) &&
        n(r.distance) !== null &&
        n(r.speed) !== null
      ) {
        cars.add(f.car);
        (geometryByCar[f.car] ??= []).push({
          layout: String(r.layout),
          d: Number(r.distance),
          v: Number(r.speed),
        });
      }
    }
  return { laps, cars: [...cars], geometryByCar };
}
