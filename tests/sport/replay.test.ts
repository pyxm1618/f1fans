import assert from "node:assert/strict";
import { test } from "node:test";
import type { Frame } from "../../sport/analysis";
import * as analysis from "../../sport/analysis";

const key = "isolated-replay";
const f = (
  stamp: number,
  type: string,
  values: Frame["values"],
  car = "44",
  session = key,
): Frame => ({ stamp, type, values, car, session });
const lap = (stamp: number, number: number, car = "44", session = key) =>
  f(stamp, "lap", { lap: number, seconds: 80 + number }, car, session);

test("A4-01: completed lap anchors bind selected car/session; missing and conflicting anchors are never guessed", () => {
  const frames = [
    lap(1000, 1),
    lap(2000, 2),
    lap(2000, 2),
    lap(3000, 3),
    lap(4000, 4),
    lap(1500, 1, "63"),
    lap(2500, 2, "63"),
    lap(900, 1, "44", "other"),
    f(5000, "lap", { lap: 5, seconds: null }),
    lap(6000, 6),
    lap(6100, 6),
    lap(7000, 7),
    f(7000, "lap", { lap: 7, seconds: 120 }),
    lap(8000, 8),
    lap(8000, 9),
    lap(10000, 10),
    lap(9500, 11),
    lap(12000, 12),
    lap(0, 0),
  ];
  const expected = [1, 2, 3, 4].map((n) => ({ lap: n, stamp: n * 1000 }));
  assert.deepEqual(analysis.lapAnchors(frames, key, "44", 11000), expected);
  assert.deepEqual(
    analysis.lapAnchors([...frames].reverse(), key, "44", 11000),
    expected,
  );
  assert.deepEqual(analysis.lapAnchors(frames, key, "63", 11000), [
    { lap: 1, stamp: 1500 },
    { lap: 2, stamp: 2500 },
  ]);
  assert.deepEqual(
    analysis.lapAnchors(frames, key, "44", 2000),
    expected.slice(0, 2),
  );
  assert.deepEqual(analysis.lapAnchors(frames, key, "", 11000), []);
});

test("A4-02: tyre age uses only unambiguous observed laps and contemporaneous stint facts; pit totals require bound complete coverage", async () => {
  const { bindFeed, publishedFeed } = await import("../../sport/feed");
  const stint = (
    stamp: number,
    startLap: number,
    endLap: number,
    ageAtStart: number | null,
    compound: string,
  ) => f(stamp, "stint", { startLap, endLap, ageAtStart, compound });
  const pit = (stamp: number, lap: number, car = "44", session = key) =>
    f(stamp, "pit", { lap, laneSec: 20, stationarySec: 2 }, car, session);
  const s1 = stint(2000, 1, 2, 3, "SOFT"),
    s2 = stint(4000, 3, 4, 0, "MEDIUM");
  const frames = [
    f(0, "position", { place: 1, lap: 1 }),
    lap(1000, 1),
    lap(2000, 2),
    s1,
    s1,
    pit(2000, 2),
    pit(2000, 2),
    lap(3000, 3),
    lap(4000, 4),
    s2,
    pit(4000, 4),
    f(4000, "position", { place: 1, lap: 4 }),
    f(0, "position", { place: 2, lap: 1 }, "63"),
    lap(3000, 2, "63"),
    pit(3000, 2, "63"),
  ];
  const full = {
    session: key,
    car: "44",
    fromSessionStart: true as const,
    start: 0,
    through: 4000,
  };
  const get = (clock: number, rows = frames, coverage = [full], car = "44") =>
    analysis.towerAt(rows, key, clock, coverage).find((r) => r.car === car)!;
  assert.equal(get(0).tyreAge, null);
  assert.equal(get(1000).tyreAge, null);
  assert.equal(get(2000).tyreAge, 4);
  assert.equal(get(2000).tyreCompound, "SOFT");
  assert.equal(get(3000).tyreAge, null);
  assert.equal(get(3000).tyreCompound, null);
  assert.equal(get(4000).tyreAge, 1);
  assert.equal(get(4000).tyreCompound, "MEDIUM");
  assert.equal(get(0).pitCount, 0);
  assert.equal(get(2000).pitCount, 1);
  assert.equal(get(4000).pitCount, 2);
  assert.equal(get(2000).pitCount, 1); // seek backwards
  assert.equal(get(4000, frames, []).pitCount, null);
  assert.equal(get(4000, frames, []).observedPitCount, 2);
  assert.equal(get(4000, frames, [{ ...full, through: 3000 }]).pitCount, null);
  assert.equal(
    get(4000, frames, [{ ...full, session: "other" }]).pitCount,
    null,
  );
  assert.equal(get(4000, frames, [{ ...full, car: "63" }]).pitCount, null);
  assert.equal(get(4000, frames, [full], "63").pitCount, null);
  assert.equal(get(4000, frames, [full], "63").observedPitCount, 1);
  assert.equal(get(4000, [...frames, pit(4000, 4, "44", "other")]).pitCount, 2);
  assert.equal(get(4000, [...frames, pit(3999, 4)]).pitCount, null);
  assert.equal(get(4000, [...frames, pit(4000, 0)]).pitCount, null);
  assert.equal(
    get(4000, [...frames, stint(3800, 2, 4, 1, "SOFT")]).tyreAge,
    null,
  );
  assert.equal(
    get(
      4000,
      frames.map((r) => (r === s2 ? stint(4000, 3, 4, null, "MEDIUM") : r)),
    ).tyreAge,
    null,
  );
  assert.equal(
    get(4000, [...frames, f(4000, "position", { place: 1, lap: 5 })]).tyreAge,
    null,
  );
  assert.equal(get(4000, [...frames].reverse()).pitCount, 2);
  assert.equal(get(4000, [...frames].reverse()).tyreAge, 1);
  // An unbounded same-car stint may overlap the selected observation: it
  // cannot silently confirm that an older, bounded record is unique.
  assert.equal(
    get(4000, [
      ...frames,
      f(4000, "stint", {
        startLap: 3,
        endLap: null,
        ageAtStart: 0,
        compound: "MEDIUM",
      }),
    ]).tyreAge,
    null,
  );
  assert.equal(
    get(4000, [
      ...frames,
      f(1000, "stint", {
        startLap: null,
        endLap: 1,
        ageAtStart: 0,
        compound: "SOFT",
      }),
    ]).tyreAge,
    1,
  );
  // A same-range receipt at a different observation time has no established
  // identity linking it to the first receipt; only exact retransmission dedups.
  assert.equal(get(4000, [...frames, { ...s2, stamp: 3999 }]).tyreAge, null);
  const raw = {
    key,
    mode: "replay" as const,
    frames,
    source: "synthetic",
    asOf: 4000,
    pitCoverage: [full],
  };
  const grant = {
    key,
    region: "CN" as const,
    from: 0,
    expires: 5000,
    scope: "isolated-test" as const,
    reference: "synthetic-control",
  };
  assert.deepEqual(
    bindFeed(raw, key, grant, "isolated-test", 4000)?.pitCoverage,
    [full],
  );
  assert.deepEqual(
    bindFeed(
      { ...raw, pitCoverage: [{ ...full, through: 5000 }] },
      key,
      grant,
      "isolated-test",
      4000,
    )?.pitCoverage,
    [],
  );
  assert.equal(bindFeed(raw, key, grant, "licensed-public", 4000), null);
  assert.equal(publishedFeed(key, 4000), null);
});
