import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  boundForecast,
  mergeForecastReceipts,
  mergeForecastCaches,
  readForecastCache,
  type ForecastCache,
} from "../../sport/forecastCache";
import type { Race } from "../../sport/data";
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const full = read("tests/sport/fixtures/gfs-shanghai-20260315.json");
const key = "2026/2/RACE",
  base = full.entries[key],
  data = base.data;
const race = {
  ...read("public/sport/v1/2026.json").races[1],
  classified: false,
} as Race;
const now = Date.parse(full.checkedUTC);
const tag = '"8c1ccf8719e752278143f84ee15b328c"',
  newTag = '"' + "2".repeat(32) + '"';
const hash = (label: string) =>
  createHash("sha256")
    .update("isolated protocol control " + label)
    .digest("hex");
const copy = (keys: string[], etag?: string) => {
  const v = structuredClone(base);
  v.data.fields = Object.fromEntries(
    keys.map((k) => [
      k,
      { ...data.fields[k], ...(etag ? { objectETag: etag } : {}) },
    ]),
  );
  return v;
};
const valid = (x: unknown) => boundForecast(x, 2026, race, "RACE", now);
const pkt = (v: any, checkedUTC = full.checkedUTC): ForecastCache => ({
  checkedUTC,
  entries: { [key]: v },
});
test("R11 exact same-index complementary fields survive a cache update, and wind needs both components", () => {
  const a = copy(["temperature", "humidity", "windU"]),
    b = copy(["temperature", "windU", "windV"]);
  const x = valid(a)!;
  assert.equal(x.data.windSpeedMps, undefined);
  const m = mergeForecastReceipts(x, valid(b))!;
  assert.deepEqual(Object.keys(m.data.fields), [
    "temperature",
    "humidity",
    "windU",
    "windV",
  ]);
  assert.equal(m.data.fields.humidity.value, 55.5);
  assert.equal(m.data.fieldStatus?.humidity.state, "retained");
  assert.equal(m.data.fieldStatus?.precipitation.state, "not_returned");
  assert.equal(m.data.windSpeedMps, data.windSpeedMps);
  const y = mergeForecastCaches(pkt(a), pkt(b), now, {
    year: 2026,
    race,
    session: "RACE",
  });
  assert.equal(
    valid(y.entries[key])?.data.fields.humidity.sha256,
    data.fields.humidity.sha256,
  );
  const z = mergeForecastCaches(y, pkt(base), now, {
    year: 2026,
    race,
    session: "RACE",
  });
  assert.equal(Object.keys(valid(z.entries[key])!.data.fields).length, 5);
  // An out-of-order checkedUTC or a response with no valid binding cannot
  // replace the prior exact session.
  const wrong = copy(["temperature"]);
  wrong.data.point.lon = 0;
  assert.equal(
    valid(
      mergeForecastCaches(y, pkt(wrong), now, {
        year: 2026,
        race,
        session: "RACE",
      }).entries[key],
    )?.data.fields.humidity.value,
    55.5,
  );
  const stale = mergeForecastCaches(y, pkt(b, "2026-03-15T04:55:00Z"), now);
  assert.equal(valid(stale.entries[key])?.data.fields.humidity.value, 55.5);
});
test("R11 conflicting same-byte evidence and S3 revisions are not cross-version unions", () => {
  const a = valid(copy(Object.keys(data.fields), tag))!;
  const changed = copy(["temperature", "humidity"], tag);
  changed.data.fields.temperature.value += 1;
  let m = mergeForecastReceipts(a, valid(changed))!;
  assert.equal(
    m.data.fields.temperature.value,
    a.data.fields.temperature.value,
  );
  assert(m.data.revisionPending);
  changed.data.fields.temperature.sha256 = hash(
    "conflicting raw digest same tag",
  );
  m = mergeForecastReceipts(a, valid(changed))!;
  assert.equal(
    m.data.fields.temperature.value,
    a.data.fields.temperature.value,
  );
  const newer = copy(["temperature"], newTag);
  newer.data.fields.temperature.sha256 = hash("actual revised object control");
  newer.data.fields.temperature.value += 1;
  m = mergeForecastReceipts(a, valid(newer))!;
  assert.deepEqual(Object.keys(m.data.fields), ["temperature"]);
  assert(m.data.sourceRevision);
  const incoherent = copy(["temperature", "humidity"], tag);
  incoherent.data.fields.humidity.objectETag = newTag;
  assert.equal(valid(incoherent), null);
  const newIndex = copy(["temperature"], tag);
  newIndex.data.indexSHA256 = hash("different index control");
  m = mergeForecastReceipts(a, valid(newIndex))!;
  assert.equal(m.data.indexSHA256, a.data.indexSHA256);
  assert(m.data.revisionPending);
});
test("R11 explicit source missing is distinct from a malformed field or same-byte contradiction", () => {
  const a = valid(copy(Object.keys(data.fields), tag))!;
  const v = copy([], newTag);
  v.data.fieldStatus = { temperature: { state: "source_nodata" } };
  assert.equal(valid(v), null);
  // Hypothetical decoder-result protocol control only: actual historical
  // NOAA bytes were non-missing. A real new proof needs a distinct digest.
  const evidence = {
    ...data.fields.temperature,
    value: null,
    objectETag: newTag,
    sha256: hash("hypothetical new nodata source"),
    grib: {
      element: "TMP",
      level: "2-HTGL",
      refSeconds: Date.parse(data.issuedUTC) / 1000,
      validSeconds: Date.parse(data.validUTC) / 1000,
      forecastSeconds: 25200,
    },
    nodata: { sample: "NaN", declaredNoData: "NaN" },
  };
  v.data.fieldStatus.temperature.evidence = evidence;
  let x = valid(v)!;
  assert(x);
  assert.equal(Object.keys(x.data.fields).length, 0);
  let m = mergeForecastReceipts(a, x)!;
  assert.equal(m.data.fields.temperature, undefined);
  assert.equal(m.data.fieldStatus?.temperature.state, "source_nodata");
  assert(m.data.sourceRevision);
  const bad = structuredClone(v);
  bad.data.fieldStatus.temperature.evidence.nodata.sample = "0";
  assert.equal(valid(bad), null);
  const wrong = structuredClone(v);
  wrong.data.fieldStatus.temperature.evidence.sha256 =
    data.fields.temperature.sha256;
  m = mergeForecastReceipts(a, valid(wrong))!;
  assert.equal(
    m.data.fields.temperature.value,
    a.data.fields.temperature.value,
  );
  const f = copy(["temperature", "windV"]);
  f.data.fields.windV.grib = {
    element: "UGRD",
    level: "10-HTGL",
    refSeconds: Date.parse(data.issuedUTC) / 1000,
    validSeconds: Date.parse(data.validUTC) / 1000,
    forecastSeconds: 25200,
  };
  assert.deepEqual(Object.keys(valid(f)!.data.fields), ["temperature"]);
});
test("R11 newer issuance supersedes without carrying old humidity, and invalid date/location cannot bind", () => {
  const at = Date.parse("2026-03-15T06:30:00Z"),
    a = boundForecast(base, 2026, race, "RACE", at)!;
  const src = copy(["temperature"]);
  src.data.issuedUTC = "2026-03-15T06:00:00Z";
  src.data.indexUrl = data.indexUrl
    .replaceAll("/00/", "/06/")
    .replace("t00z", "t06z")
    .replace("f007", "f001");
  src.data.indexSHA256 = hash("new run");
  const t = src.data.fields.temperature;
  t.sourceURL = src.data.indexUrl.slice(0, -4);
  t.idxLine = t.idxLine
    .replace("d=2026031500", "d=2026031506")
    .replace("7 hour", "1 hour");
  t.sha256 = hash("new cycle temp");
  const b = boundForecast(src, 2026, race, "RACE", at)!;
  assert(b);
  const m = mergeForecastReceipts(a, b)!;
  assert.deepEqual(Object.keys(m.data.fields), ["temperature"]);
  assert.equal(mergeForecastReceipts(m, a)?.data.issuedUTC, b.data.issuedUTC);
  assert.equal(
    boundForecast(
      { ...src, data: { ...src.data, point: { lat: 0, lon: 0 } } },
      2026,
      race,
      "RACE",
      at,
    ),
    null,
  );
  assert.equal(
    boundForecast(src, 2026, race, "RACE", Date.parse("2026-03-15T07:00:00Z")),
    null,
  );
});

test("R11 actual Python six-digit receipt timestamp remains readable", async () => {
  const iso = new Date(Date.now() - 1000).toISOString();
  const cache = { ...full, checkedUTC: iso.slice(0, -1) + "123Z" };
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(cache))) as typeof fetch;
  try {
    assert.equal(
      (await readForecastCache(new AbortController().signal)).checkedUTC,
      cache.checkedUTC,
    );
  } finally {
    globalThis.fetch = original;
  }
});
