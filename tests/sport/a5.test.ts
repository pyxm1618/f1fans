import assert from "node:assert/strict";
import { test } from "node:test";
import { normalize } from "../../tools/research/historical.mjs";
import { toFrames } from "../../tools/research/frames.mjs";
import { atTime, controlScopeLabel } from "../../sport/analysis";
import { bindFeed, publishedFeed } from "../../sport/feed";

test("A5 OBS13 keeps verified race-control scope, source lap and timestamp; never relabels unknown as global", () => {
  const key = "isolated/flags",
    epoch = Date.UTC(2000, 0, 1);
  const raw = (
    i: number,
    scope: unknown,
    driver_number: number | null,
    sector: unknown,
    lap_number: unknown,
    flag: string,
    session_key = 98,
  ) => ({
    session_key,
    date: new Date(epoch + i * 1000).toISOString(),
    scope,
    driver_number,
    sector,
    lap_number,
    category: "Flag",
    flag,
  });
  const input = [
    raw(0, "Sector", null, 12, 5, "YELLOW"),
    raw(1, "Track", null, null, 6, "YELLOW"),
    raw(2, "Driver", 44, null, 7, "BLACK AND WHITE"),
    raw(3, "Sector", null, 12, 8, "CLEAR"),
    raw(4, "Other", null, 0, -1, "GREEN"),
    raw(5, "Driver", null, null, 9, "BLACK"),
    raw(6, "Track", null, null, 10, "GREEN", 99),
  ];
  const filtered = normalize("race_control", input, 98),
    frames = toFrames("race_control", 98, key, filtered);
  const grant = {
    key,
    region: "CN" as const,
    from: epoch - 1,
    expires: epoch + 6000,
    scope: "isolated-test" as const,
    reference: "synthetic",
  };
  const feed = bindFeed(
    { key, frames, mode: "replay", source: "synthetic", asOf: epoch + 5000 },
    key,
    grant,
    "isolated-test",
    epoch + 5000,
  )!;
  assert.equal(feed.frames.length, 6);
  assert.deepEqual(
    feed.frames.map((f) => [
      f.stamp - epoch,
      f.values.scope,
      f.values.sector,
      f.values.lap,
      f.values.flag,
    ]),
    [
      [0, "Sector", 12, 5, "YELLOW"],
      [1000, "Track", null, 6, "YELLOW"],
      [2000, "Driver", null, 7, "BLACK AND WHITE"],
      [3000, "Sector", 12, 8, "CLEAR"],
      [4000, null, null, null, "GREEN"],
      [5000, "Driver", null, 9, "BLACK"],
    ],
  );
  assert.deepEqual(feed.frames.map(controlScopeLabel), [
    "分区",
    "全赛道",
    "车手 44",
    "分区",
    "范围未知",
    "车手范围 · 车号未知",
  ]);
  assert.deepEqual(
    atTime(feed.frames, key, epoch + 1000, "44").map((f) => f.values.scope),
    ["Sector", "Track"],
  );
  assert.equal(atTime(feed.frames, key, epoch + 5000, "44").length, 5);
  assert.equal(atTime(feed.frames, key, epoch + 5000, "63").length, 4);
  assert.equal(atTime(feed.frames, "other", epoch + 5000).length, 0);
  assert.equal(publishedFeed(key, epoch + 5000), null);
  assert.equal(
    bindFeed(
      { key, frames, mode: "replay", source: "synthetic", asOf: epoch + 5000 },
      key,
      grant,
      "licensed-public",
      epoch + 5000,
    ),
    null,
  );
});

import { readFileSync } from "node:fs";
import {
  raceClassifications,
  rows,
  type Season,
  type SessionBook,
} from "../../sport/data";
import { standingChoices } from "../../sport/standingIdentity";
import * as gridFinish from "../../sport/gridFinish";

const loadBook = (year: number) => {
  const season = JSON.parse(
    readFileSync("public/sport/v1/" + year + ".json", "utf8"),
  ) as Season;
  const book = JSON.parse(
    readFileSync("public/sport/v1/" + year + "-sessions.json", "utf8"),
  ) as SessionBook;
  const choices = standingChoices(
    rows(season.ds, "ds"),
    "ds",
    raceClassifications(book),
  );
  return { season, book, choices };
};

test("A5 OBS18 actual grid to official finishing classification binds precisely; special outcomes are not rank gains", () => {
  const lookup = (year: number, id: string, round: number) => {
    const { season, book, choices } = loadBook(year);
    return gridFinish
      .gridFinishRows(season, book, choices.find((c) => c.id === id)!)
      .filter((r) => r.round === round);
  };
  const [max] = lookup(2026, "max-verstappen", 23),
    [lando] = lookup(2026, "lando-norris", 23);
  assert.deepEqual(
    [max.grid, max.recordedStart, max.final, max.gain],
    ["4", "4", "1", 3],
  );
  assert.deepEqual(
    [lando.grid, lando.recordedStart, lando.final, lando.gain],
    ["7", "7", "5", 2],
  );
  const [dns] = lookup(2005, "kimi-raikkonen", 9);
  assert.deepEqual([dns.grid, dns.final, dns.gain], ["2", "DNS", null]);
  assert.match(dns.note, /未发车/);
  const [dq] = lookup(2025, "lewis-hamilton", 2);
  assert.deepEqual([dq.grid, dq.final, dq.gain], ["5", "DSQ", null]);
  assert.match(dq.note, /取消资格/);
  const [ocon] = lookup(2025, "esteban-ocon", 2);
  assert.deepEqual([ocon.grid, ocon.final, ocon.gain], ["11", "5", 6]);
  const [retired] = lookup(1976, "carlos-reutemann", 1);
  assert.equal(retired.final, "12");
  assert.equal(retired.gain, null);
  assert.match(retired.note, /退赛/);
  const [pitLane] = lookup(2005, "kimi-raikkonen", 1);
  assert.deepEqual(
    [pitLane.grid, pitLane.recordedStart, pitLane.final, pitLane.gain],
    ["10", "PL", "8", null],
  );
  const [mismatch] = lookup(1961, "jim-clark", 3);
  assert.deepEqual(
    [mismatch.grid, mismatch.recordedStart, mismatch.final, mismatch.gain],
    ["16", "18", "12", null],
  );
  const fagioli = lookup(1951, "luigi-fagioli", 4).find((r) => r.car === "8")!;
  assert.equal(fagioli.final, "1");
  assert.equal(fagioli.gain, null);
  assert.match(fagioli.note, /共享/);
  const fangio = lookup(1951, "juan-manuel-fangio", 4);
  assert(
    fangio.some(
      (r) =>
        r.car === "8" && r.final === "1" && r.gain === null && r.grid === null,
    ),
  );
  assert(fangio.every((r) => r.gain === null));

  const { season, book, choices } = loadBook(2026),
    choice = choices.find((c) => c.id === "max-verstappen")!;
  const get = (b: SessionBook) =>
    gridFinish.gridFinishRows(season, b, choice).find((r) => r.round === 23)!;
  const missing = structuredClone(book);
  missing.detail["23"].grid = missing.detail["23"].grid.filter(
    (r) => r[1] !== "max-verstappen",
  );
  assert.equal(get(missing).grid, null);
  assert.equal(get(missing).gain, null);
  const duplicate = structuredClone(book);
  duplicate.detail["23"].grid.push(
    duplicate.detail["23"].grid.find((r) => r[1] === "max-verstappen")!,
  );
  assert.equal(get(duplicate).grid, null);
  assert.equal(get(duplicate).gain, null);
  const duplicateResult = structuredClone(book);
  duplicateResult.detail["23"].results.RACE.push(
    duplicateResult.detail["23"].results.RACE.find(
      (r) => r[1] === "max-verstappen",
    )!,
  );
  assert(
    gridFinish
      .gridFinishRows(season, duplicateResult, choice)
      .filter((r) => r.round === 23)
      .every((r) => r.gain === null),
  );
  assert.deepEqual(
    gridFinish.gridFinishRows(season, { ...book, year: 2025 }, choice),
    [],
  );
  assert.deepEqual(
    gridFinish.gridFinishRows(season, book, { ...choice, ambiguous: true }),
    [],
  );
  const teamChoices = standingChoices(
    rows(season.ts, "ts"),
    "ts",
    raceClassifications(book),
  );
  const ferrari = gridFinish
    .gridFinishRows(season, book, teamChoices.find((c) => c.id === "ferrari")!)
    .filter((r) => r.round === 23);
  assert.equal(ferrari.length, 2);
  assert(ferrari.every((r) => r.constructor === "ferrari"));
  assert.deepEqual(ferrari.map((r) => r.car).sort(), ["16", "44"]);
  const future = loadBook(2027);
  assert.deepEqual(
    gridFinish.gridFinishRows(future.season, future.book, choice),
    [],
  );
});
