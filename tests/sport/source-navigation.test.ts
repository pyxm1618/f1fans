import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dynamicSourceLink,
  namedSourceLinks,
  type SourceScope,
} from "../../sport/sourceNavigation";
import type { Season, SessionBook } from "../../sport/data";
const read = (f: string) =>
  JSON.parse(readFileSync("public/sport/v1/" + f + ".json", "utf8"));
const historical: SourceScope = {
  year: 2026,
  season: read("2026"),
  book: read("2026-sessions"),
  weather: read("2026-weather"),
};
const future = (): SourceScope => ({
  year: 2027,
  season: read("2027"),
  book: read("2027-sessions"),
  weather: null,
});
const at = Date.parse("2027-01-02T04:00:00Z");
test("source directory named 2026 evidence stays on both real tyre strategy races", () => {
  const links = namedSourceLinks("11", historical);
  assert.equal(links.length, 2);
  assert(
    links.every(
      (l) => l.year === 2026 && l.to.endsWith("session=RACE#tyre-strategy"),
    ),
  );
  assert(links.some((l) => l.label.includes("阿布扎比")));
  assert(links.some((l) => l.label.includes("卡塔尔")));
  assert.equal(namedSourceLinks("11", future()).length, 0);
  assert(
    namedSourceLinks("13", historical)[0].to.endsWith("#selected-race-events"),
  );
  assert(namedSourceLinks("16", historical)[0].to.endsWith("#obs16"));
});
test("the published first-round result is the target, without fake future data", () => {
  const next = future(),
    r = next.season!.races[0],
    d = next.book!.detail["1"];
  // Actual official historical source rows in an intentionally isolated
  // first-result control, not real 2027 results.
  d.results.RACE = structuredClone(historical.book!.detail["1"].results.RACE);
  r.classified = true;
  assert.match(
    dynamicSourceLink("04", next, null, at)!.to,
    /\/2027\/1\?phase=recap&session=RACE#obs04$/,
  );
  for (const k of ["05", "08", "12", "19", "20"])
    assert.equal(dynamicSourceLink(k, next, null, at), null, k);
  for (const k of ["04", "05", "06", "08", "09", "12", "14", "18", "19", "20"])
    assert.equal(dynamicSourceLink(k, future(), null, at), null, k);
  assert(
    dynamicSourceLink("04", historical, null, at)!.to.includes("/2026/23?"),
  );
});
test("published practice has its own entry before a race exists and cannot impersonate pit/fastest telemetry", () => {
  const next = future(),
    d = next.book!.detail["1"];
  d.results.FP1 = structuredClone(historical.book!.detail["1"].results.FP1);
  assert.match(
    dynamicSourceLink("04", next, null, at)!.to,
    /\/2027\/1.*session=FP1#obs04$/,
  );
  assert.match(
    dynamicSourceLink("05", next, null, at)!.to,
    /\/2027\/1.*session=FP1#obs05$/,
  );
  assert.match(
    dynamicSourceLink("20", next, null, at)!.to,
    /season=2027&round=1&session=FP1#obs20$/,
  );
  for (const k of ["06", "08", "12", "14", "18", "19"])
    assert.equal(dynamicSourceLink(k, next, null, at), null, k);
  assert(dynamicSourceLink("09", historical, null, at)!.to.endsWith("#obs09"));
  // A foreign-year station receipt does not create a link to invented weather.
  next.weather = historical.weather;
  assert.equal(dynamicSourceLink("09", next, null, at), null);
});
test("a genuine same-race forecast receipt yields a link only in its valid prestart window", () => {
  const control: SourceScope = {
    ...historical,
    season: structuredClone(historical.season!),
  };
  control.season!.races[1].classified = false;
  const archived = JSON.parse(
    readFileSync("tests/sport/fixtures/gfs-shanghai-20260315.json", "utf8"),
  );
  const valid = dynamicSourceLink(
    "10",
    control,
    archived,
    Date.parse("2026-03-15T05:00:00Z"),
  );
  assert.match(valid!.to, /\/2026\/2\?phase=overview&session=RACE#obs10$/);
  assert.equal(
    dynamicSourceLink(
      "10",
      control,
      archived,
      Date.parse("2026-03-15T08:00:00Z"),
    ),
    null,
  );
  assert.equal(dynamicSourceLink("10", future(), archived, at), null);
});
