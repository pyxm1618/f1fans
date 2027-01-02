import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validRefreshManifest, type Race, rows } from "../../sport/data";
import { boundForecast } from "../../sport/forecastCache";
import manifest from "../../public/sport/v1/manifest.json";
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
test("exact full-year source-backed station/session coverage and newly imported classifications", () => {
  const year = read("public/sport/v1/2026.json");
  const book = read("public/sport/v1/2026-sessions.json").detail;
  const weather = read("public/sport/v1/2026-weather.json");
  let n = 0;
  for (const r of year.races) {
    const wanted = r.sessions
      .filter(([k, d, t]: any) => d && t && book[r.round].results[k]?.length)
      .map(([k]: any) => k)
      .sort();
    const actual = Object.keys(weather.races[r.round]).sort();
    assert.deepEqual(actual, wanted);
    n += wanted.length;
    assert(rows(book[r.round].dotd, "dotd").length > 0);
    for (const k of wanted) {
      const x = weather.races[r.round][k];
      assert.equal(x.raceId, r.id);
      assert.equal(x.layout, r.circuitLayoutId);
      assert(x.observations.length > 0);
      assert(x.distanceKm <= 85);
    }
  }
  assert.equal(year.races.length, 23);
  assert.equal(n, 114);
  assert.equal(weather.races["15"].RACE.license, "Public domain");
  assert.equal(weather.races["23"].RACE.station, "AEI0000OMAA");
});
test("same-origin refresh manifest permits only matching source columns and release identities", () => {
  assert(validRefreshManifest(manifest, "2027.0.0-beta1"));
  assert(
    !validRefreshManifest(
      {
        ...manifest,
        files: { ...manifest.files, "../escape.json": "a".repeat(64) },
      },
      "2027.0.0-beta1",
    ),
  );
  assert(
    !validRefreshManifest(
      {
        ...manifest,
        columns: { ...manifest.columns, sessions: ["fabricated"] },
      },
      "2027.0.0-beta1",
    ),
  );
  assert(
    !validRefreshManifest(
      {
        ...manifest,
        releases: manifest.releases.map((r) => ({
          ...r,
          license: "research-only",
        })),
      },
      "2027.0.0-beta1",
    ),
  );
  assert(!validRefreshManifest(manifest, "2027.9.9"));
  assert(
    !validRefreshManifest(
      { ...manifest, weatherCoverage: { "2026": 109 } },
      "2027.0.0-beta1",
    ),
  );
});
test("legacy rank-first champion snapshots cannot activate after the evidence-version fix", () => {
  const legacy = { ...manifest, championEvidence: undefined };
  assert(!validRefreshManifest(legacy, "2027.0.0-beta1"));
  const a = read("public/sport/v1/archive.json");
  assert.equal(a.championEvidence, manifest.championEvidence);
  assert.deepEqual(a.champions["2027"], [null, null]);
  assert.deepEqual(a.champions["2026"], ["kimi-antonelli", "mercedes"]);
  assert.deepEqual(a.champions["1950"], ["nino-farina", null]);
});
test("real Shanghai March 2026 archived forecast validates exact pre-race schedule and 6–7 hour APCP interval", () => {
  const actual = read("tests/sport/fixtures/gfs-shanghai-20260315.json")
    .entries["2026/2/RACE"];
  const race: Race = {
    ...read("public/sport/v1/2026.json").races[1],
    classified: false,
  };
  const at = Date.parse("2026-03-15T05:00:00Z");
  const v = boundForecast(actual, 2026, race, "RACE", at);
  assert(v);
  assert.equal(Object.keys(v.data.fields).length, 5);
  assert.equal(v.data.fields.temperature.value, 15.4068542480469);
  assert.equal(
    v.data.fields.precipitation.accumulationStartUTC,
    "2026-03-15T06:00:00+00:00",
  );
  assert.equal(
    boundForecast(actual, 2026, { ...race, classified: true }, "RACE", at),
    null,
  );
  assert.equal(boundForecast(actual, 2026, race, "SPRINT", at), null);
  assert.equal(
    boundForecast(
      actual,
      2026,
      race,
      "RACE",
      Date.parse("2026-03-15T08:00:00Z"),
    ),
    null,
  );
  const altered = structuredClone(actual);
  altered.data.fields.precipitation.idxLine =
    altered.data.fields.precipitation.idxLine.replace("6-7 hour", "1-7 hour");
  altered.data.fields.precipitation.accumulationStartUTC =
    "2026-03-15T01:00:00Z";
  assert(
    !boundForecast(altered, 2026, race, "RACE", at)?.data.fields.precipitation,
  );
});
