import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type Race, rows } from "../../sport/data";
import { boundForecast } from "../../sport/forecastCache";
import {
  sessionTimingFields,
  fastestRecords,
  hasHistoricalReplay,
} from "../../sport/sessionFacts";
import {
  displayStartPosition,
  startPositionEvidence,
} from "../../sport/gridFinish";
const j = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const season = j("public/sport/v1/2027.json");
const april = season.races[4] as Race;
const actual = j("tests/sport/fixtures/gfs-shanghai-20270102.json");
const book = (y: number, r: number) =>
  j("public/sport/v1/" + y + "-sessions.json").detail[String(r)];
test("review #1 practice and qualifying timing are same-session official classification data", () => {
  const abu = book(2026, 23);
  assert.equal(sessionTimingFields(abu, "FP1").records.length, 22);
  assert.equal(sessionTimingFields(abu, "FP1").records[0].time, "1:26.381");
  assert.equal(sessionTimingFields(abu, "FP1").records[0].laps, 25);
  assert.equal(sessionTimingFields(abu, "QUALIFYING").records.length, 22);
  assert.deepEqual(
    ["q1", "q2", "q3"].map(
      (k) => sessionTimingFields(abu, "QUALIFYING").records[0][k],
    ),
    ["1:24.544", "1:24.110", "1:23.956"],
  );
  assert.equal(fastestRecords(abu, "FP1").length, 0);
  assert(
    !hasHistoricalReplay(abu, "FP1") && !hasHistoricalReplay(abu, "QUALIFYING"),
  );
  assert.equal(fastestRecords(abu, "RACE").length, 21);
  const china = book(2026, 2);
  assert(
    hasHistoricalReplay(china, "SPRINT") && hasHistoricalReplay(china, "RACE"),
  );
  const old = book(2003, 1);
  assert.equal(
    sessionTimingFields(old, "QUALIFYING").records[0].time,
    "1:27.173",
  );
  assert.equal(
    sessionTimingFields(old, "QUALIFYING").fields[0].label,
    "已公布时长",
  );
  assert.equal(sessionTimingFields(old, "Q1").records[0].time, "1:26.372");
  const future = book(2027, 5);
  assert.equal(sessionTimingFields(future, "FP1").records.length, 0);
  assert.equal(fastestRecords(future, "RACE").length, 0);
  assert(!hasHistoricalReplay(future, "RACE"));
});
test("review #2 grid and actual start evidence are not substituted for each other", () => {
  const d = book(2003, 1);
  const f = (detail: any, id: string) =>
    rows(detail.results.RACE, "sessions").find((x) => x.driverId === id)!;
  let v = startPositionEvidence(d, "RACE", f(d, "kimi-raikkonen"));
  assert.equal(v.initial, "15");
  assert.equal(v.recorded, "PL");
  assert.equal(displayStartPosition(v.initial), "P15");
  assert.equal(displayStartPosition(v.recorded), "维修区发车");
  const ordinary = startPositionEvidence(d, "RACE", f(d, "david-coulthard"));
  assert.equal(ordinary.initial, "11");
  assert.equal(ordinary.recorded, "11");
  const brazil = book(2025, 21);
  v = startPositionEvidence(brazil, "RACE", f(brazil, "max-verstappen"));
  assert.equal(v.initial, "PL");
  assert.equal(v.recorded, "PL");
  const shared = book(1951, 4);
  v = startPositionEvidence(shared, "RACE", f(shared, "juan-manuel-fangio"));
  assert.equal(v.initial, null);
  assert.equal(v.recorded, null);
  assert.equal(v.shared, true);
  assert.match(v.startLabel, /共享驾驶/);
  const other = startPositionEvidence(
    shared,
    "RACE",
    f(shared, "luigi-fagioli"),
  );
  assert.equal(other.initial, "7");
  assert.equal(other.shared, true);
  const absent = structuredClone(d);
  absent.grid = absent.grid.filter((x: any) => x[1] !== "kimi-raikkonen");
  v = startPositionEvidence(absent, "RACE", f(absent, "kimi-raikkonen"));
  assert.equal(v.initial, null);
  assert.equal(v.recorded, "PL");
});
function candidate(race: Race, data: any, start: string) {
  return {
    year: 2027,
    round: race.round,
    session: "RACE",
    layout: race.circuitLayoutId,
    release: season.release,
    scheduledStartUTC: start,
    data,
  };
}
test("review #4 actual January NOAA receipt cannot be re-labelled April at the same Shanghai coordinates", () => {
  const forged = candidate(
    april,
    {
      ...actual,
      issuedUTC: "2027-04-18T00:00:00Z",
      validUTC: "2027-04-18T07:00:00Z",
    },
    "2027-04-18T07:00:00Z",
  );
  assert.equal(
    boundForecast(forged, 2027, april, "RACE", Date.parse("2027-04-18T00:01Z")),
    null,
  );
  assert.equal(
    boundForecast(
      { ...forged, data: { ...forged.data, issuedUTC: "2027-04-18T00:00:00" } },
      2027,
      april,
      "RACE",
      Date.parse("2027-04-18T00:01Z"),
    ),
    null,
  );
  // The real receipt has exactly the tested provider proof; bind it to a
  // synthetic local protocol-control session at its real January valid time.
  // This is intentionally NOT a scheduled F1 race and never public data.
  const january = {
    ...april,
    sessions: [["RACE", "2027-01-02", "06:00"]],
  } as Race;
  const c = candidate(january, actual, "2027-01-02T06:00:00Z"),
    now = Date.parse("2027-01-02T01:00Z");
  const checked = boundForecast(c, 2027, january, "RACE", now)!;
  assert.equal(checked.data.fields.temperature.value, 6.6284118652344);
  assert.equal(Object.keys(checked.data.fields).length, 5);
  assert.equal(
    boundForecast(
      {
        ...c,
        data: { ...actual, indexUrl: actual.indexUrl.replace("/18/", "/12/") },
      },
      2027,
      january,
      "RACE",
      now,
    ),
    null,
  );
  const cases = [
    {
      sourceURL: actual.fields.temperature.sourceURL.replace(
        "gfs.20270101",
        "gfs.20270102",
      ),
    },
    { sourceURL: actual.fields.temperature.sourceURL.replace("/18/", "/12/") },
    { sourceURL: actual.fields.temperature.sourceURL.replace("t18z", "t12z") },
    { sourceURL: actual.fields.temperature.sourceURL.replace("f012", "f013") },
    {
      idxLine: actual.fields.temperature.idxLine.replace(
        "d=2027010118",
        "d=2027010112",
      ),
    },
    {
      idxLine: actual.fields.temperature.idxLine.replace("12 hour", "13 hour"),
    },
    { idxLine: actual.fields.temperature.idxLine.replace("TMP", "RH") },
    {
      idxLine: actual.fields.temperature.idxLine.replace(
        "2 m above ground",
        "10 m above ground",
      ),
    },
    { unit: "[K]" },
    { range: "bytes=0-99" },
    { contentRange: "bytes 412666518-413527350/535346184" },
  ];
  for (const patch of cases) {
    const data = {
      ...actual,
      fields: { temperature: { ...actual.fields.temperature, ...patch } },
    };
    assert.equal(
      boundForecast({ ...c, data }, 2027, january, "RACE", now),
      null,
      JSON.stringify(patch),
    );
  }
  const badPrecip = {
    ...actual.fields.precipitation,
    idxLine: actual.fields.precipitation.idxLine.replace("6-12", "5-12"),
  };
  const mixed = {
    ...actual,
    fields: {
      temperature: actual.fields.temperature,
      precipitation: badPrecip,
      windU: {
        ...actual.fields.windU,
        idxLine: actual.fields.windU.idxLine.replace("UGRD", "VGRD"),
      },
      windV: actual.fields.windV,
    },
  };
  const result = boundForecast(
    { ...c, data: mixed },
    2027,
    january,
    "RACE",
    now,
  )!;
  assert.deepEqual(Object.keys(result.data.fields), ["temperature", "windV"]);
  assert.equal(result.data.windSpeedMps, undefined);
  assert.equal(
    boundForecast(
      {
        ...c,
        data: {
          ...actual,
          fields: {
            precipitation: {
              ...actual.fields.precipitation,
              accumulationStartUTC: "2027-01-02T01:00Z",
            },
          },
        },
      },
      2027,
      january,
      "RACE",
      now,
    ),
    null,
  );
  assert.equal(
    boundForecast({}, 2027, april, "RACE", Date.parse("2027-04-18T00:01Z")),
    null,
  );
  assert.deepEqual(j("sport/raceForecasts.json"), {});
});
