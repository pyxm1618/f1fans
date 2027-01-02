import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boundForecast } from "../../sport/forecastCache";
import { averageLapSpeed } from "../../sport/HistoricalStory";
import { type Race } from "../../sport/data";
import { sessionGridFinishRows } from "../../sport/gridFinish";
const s = JSON.parse(readFileSync("public/sport/v1/2027.json", "utf8"));
const race = s.races[4] as Race,
  session = "RACE",
  now = Date.parse("2027-04-18T00:01Z");
test("forecast cache binds exact race/session, coordinates and current source issue/validity", () => {
  // Only synthetic protocol control; never a public forecast.
  const sourceURL =
    "https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20270418/00/atmos/gfs.t00z.pgrb2.0p25.f007";
  const draft = {
    year: 2027,
    round: race.round,
    session,
    layout: race.circuitLayoutId,
    release: s.release,
    scheduledStartUTC: "2027-04-18T07:00:00Z",
    data: {
      issuedUTC: "2027-04-18T00:00Z",
      validUTC: "2027-04-18T07:00Z",
      point: {
        lat: race.forecastCoordinate![0],
        lon: race.forecastCoordinate![1],
      },
      source: "https://registry.opendata.aws/noaa-gfs-bdp-pds/",
      indexStatus: 200,
      indexUrl: sourceURL + ".idx",
      indexSHA256: "b".repeat(64),
      fields: {
        temperature: {
          value: 17,
          unit: "[C]",
          httpStatus: 206,
          sha256: "a".repeat(64),
          sourceURL,
          idxLine: "581:1000:d=2027041800:TMP:2 m above ground:7 hour fcst:",
          range: "bytes=1000-1999",
          contentRange: "bytes 1000-1999/3000",
          grid: [1440, 721],
          geoTransform: [-180.125, 0.25, 0, 90.125, 0, -0.25],
        },
      },
    },
  };
  assert.equal(
    boundForecast(draft, 2027, race, session, now)?.data.fields.temperature
      .value,
    17,
  );
  assert.equal(
    boundForecast({ ...draft, session: "FP1" }, 2027, race, session, now),
    null,
  );
  assert.equal(
    boundForecast({ ...draft, round: 99 }, 2027, race, session, now),
    null,
  );
  assert.equal(
    boundForecast(
      { ...draft, data: { ...draft.data, point: { lat: 0, lon: 0 } } },
      2027,
      race,
      session,
      now,
    ),
    null,
  );
  assert.equal(
    boundForecast(
      { ...draft, data: { ...draft.data, validUTC: "2027-01-02T06:00Z" } },
      2027,
      race,
      session,
      now,
    ),
    null,
  );
  assert.equal(
    boundForecast(draft, 2027, race, session, Date.parse("2027-01-02T06:00Z")),
    null,
  );
  assert.equal(
    boundForecast(
      {
        ...draft,
        data: {
          ...draft.data,
          fields: {
            temperature: { ...draft.data.fields.temperature, unit: "[K]" },
          },
        },
      },
      2027,
      race,
      session,
      now,
    ),
    null,
  );
});
test("fastest-lap average is a labeled geometry/time calculation, not instantaneous telemetry", () => {
  assert.equal(averageLapSpeed("1:27.335", 5.281), "217.7");
  assert.equal(averageLapSpeed(null, 5.281), null);
  assert.equal(averageLapSpeed("1:27.335", null), null);
  assert.equal(averageLapSpeed("DNF", 5.281), null);
});
test("same-session start/finish uses prior audited rank identity and rejects DSQ", () => {
  const detail = JSON.parse(
    readFileSync("public/sport/v1/2025-sessions.json", "utf8"),
  ).detail["2"];
  const race = sessionGridFinishRows(detail, "RACE", 2),
    sprint = sessionGridFinishRows(detail, "SPRINT", 2);
  assert.equal(race.find((x) => x.driver === "oscar-piastri")?.final, "1");
  assert.equal(sprint.find((x) => x.driver === "lewis-hamilton")?.final, "1");
  assert.equal(race.find((x) => x.driver === "lewis-hamilton")?.gain, null);
});
