import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  editorialFor,
  exactLapEvents,
  restartAt,
  eventLapLabel,
} from "../../sport/selectedRaceFacts";
import { matchedWeather } from "../../sport/ModelledWeather";
const j = (n: string) =>
  JSON.parse(readFileSync("public/sport/" + n + ".json", "utf8"));
const season = j("v1/2026"),
  book = j("v1/2026-sessions");
const r = (n: number) => season.races.find((r: any) => r.round === n);
const detail = (n: number) => book.detail[String(n)];
test("selected historical events retain source attribution, conflict nulls and independently verified restart", () => {
  const asset = j("editorial-facts-2026");
  assert.equal(asset.events.length, 26);
  assert.equal(new Set(asset.events.map((x: any) => x.round)).size, 14);
  assert.equal(asset.strategies.length, 6);
  assert(asset.license.wikiLicense.includes("by-sa/4.0"));
  assert(!JSON.stringify(asset).includes("sourceReported"));
  const monaco = editorialFor(2026, r(6), "RACE", detail(6));
  assert(monaco.events.every((x) => x.lap === null));
  assert.equal(exactLapEvents(monaco.events, 65).length, 0);
  assert.equal(restartAt(monaco.events, 71).length, 1);
  assert(monaco.events.some((x) => eventLapLabel(x).includes("具体圈未核定")));
  const mexico = editorialFor(2026, r(19), "RACE", detail(19));
  assert(
    mexico.events.some(
      (x) => x.lap === 59 && eventLapLabel(x).includes("报道事故圈"),
    ),
  );
  assert.equal(exactLapEvents(mexico.events, 59).length, 0);
  const q = editorialFor(2026, r(22), "RACE", detail(22));
  assert.equal(eventLapLabel(exactLapEvents(q.events, 11)[0]), "第 11 圈期间");
});
test("reported tyre strategy and actual pit identity stay separate; wrong session/vehicle cannot bind", () => {
  const a = editorialFor(2026, r(23), "RACE", detail(23));
  const max = a.strategies.find((x) => x.driver === "max-verstappen")!;
  assert.deepEqual(max.sourcePitLaps, [14, 34]);
  assert.equal(max.confidence, "reported_with_disagreement");
  assert.equal(exactLapEvents(a.events, 57)[0].kind, "OVERTAKE");
  assert(
    a.events.some(
      (x) =>
        x.kind === "STEWARDS_DECISION" &&
        x.placement === "postrace" &&
        x.lap === null,
    ),
  );
  assert.equal(
    editorialFor(2026, r(23), "SPRINT", detail(23)).events.length,
    0,
  );
  assert.equal(
    editorialFor(
      2026,
      { ...r(23), circuitLayoutId: "yas-marina-1" },
      "RACE",
      detail(23),
    ).strategies.length,
    0,
  );
  const bad = structuredClone(detail(23));
  const x = bad.pit.find((x: any) => x[0] === "max-verstappen");
  x[1] = 15;
  assert(
    !editorialFor(2026, r(23), "RACE", bad).strategies.some(
      (x) => x.driver === "max-verstappen",
    ),
  );
});
test("daily model reanalysis immutable source slices: exact source day and no future/other session substitution", () => {
  const m = j("modelled-weather/manifest");
  let count = 0;
  for (const [year, hash] of Object.entries(m.files)) {
    const p = readFileSync("public/sport/modelled-weather/" + year + ".json");
    assert.equal(createHash("sha256").update(p).digest("hex"), hash);
    const b = JSON.parse(p.toString());
    assert.equal(b.year, Number(year));
    count += Object.keys(b.data).length;
  }
  assert.equal(count, 1167);
  assert.equal(m.coverage["2026"].length, 19);
  assert(!m.coverage["2026"].includes(23));
  assert(!m.files["2027"]);
  assert(!m.coverage["2023"].includes(21));
  const china = j("modelled-weather/2026").data["2026/2"];
  assert.equal(matchedWeather(china, 2026, r(2), "RACE")?.airMaxC, 16.5);
  assert.equal(china.rainMm, 0.2);
  assert.equal(china.rainHours, 2);
  assert.equal(china.windMaxKmh, 14);
  assert.equal(matchedWeather(china, 2026, r(2), "SPRINT"), null);
  assert.equal(matchedWeather(china, 2026, r(23), "RACE"), null);
  assert.equal(
    matchedWeather({ ...china, sourceDay: "2026-03-16" }, 2026, r(2), "RACE"),
    null,
  );
  assert.equal(
    matchedWeather({ ...china, layout: "other" }, 2026, r(2), "RACE"),
    null,
  );
  assert.equal(
    matchedWeather({ ...china, rainMm: null }, 2026, r(2), "RACE"),
    null,
  );
  assert.equal(
    matchedWeather({ ...china, rainMm: 0 }, 2026, r(2), "RACE")?.rainMm,
    0,
  );
  assert.equal(m.provenance.license, "CC BY-SA 4.0");
});
