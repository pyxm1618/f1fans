import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { ForecastReader, legalRecord } from "../../sport/providers";
import {
  cleanPace,
  forecast,
  activePenalties,
  project,
  strategic,
  atTime,
  compareLines,
  verdict,
  stats,
  type RaceClassification,
} from "../../sport/analysis";
import {
  normalize,
  endpoints,
  probe,
} from "../../tools/research/historical.mjs";
import { toFrames } from "../../tools/research/frames.mjs";
import { bindFeed, publishedFeed } from "../../sport/feed";
import {
  seasons,
  latest,
  rows,
  ics,
  bj,
  readFacts,
  raceClassifications,
} from "../../sport/data";
import { features } from "../../sport/features";
const base = "public/sport/v1/",
  j = (name: string) => JSON.parse(readFileSync(base + name + ".json", "utf8"));
const season = j("2027"),
  stable = j("2026"),
  abu = j("2026-sessions").detail["23"],
  archive = j("archive"),
  m = j("manifest");
const sh = season.races[4];
const historical = j("2025-sessions").detail["2"];
test("all immutable slices verify and carry their year and grant; correct manifest/hash/schema", () => {
  assert.equal(seasons.length, 78);
  for (const [f, d] of Object.entries(m.files)) {
    assert.equal(
      createHash("sha256")
        .update(readFileSync(base + f))
        .digest("hex"),
      d,
    );
    if (f !== "archive.json")
      assert.equal(j(f.slice(0, -5)).year, Number(f.slice(0, 4)));
  }
  assert.equal(m.releases[1].schema, "v7.0.0");
  assert.equal(features.length, 21);
});
test("OBS01 independent weekends, China R5, China time, and calendar daylight rollover", () => {
  assert.equal(latest, 2027);
  assert.equal(sh.grandPrixId, "china");
  assert.equal(sh.sessions.length, 5);
  assert(!sh.sessions.some((s) => s[0] === "SPRINT"));
  assert.match(bj(sh.date, sh.time), /15:00/);
  assert.match(ics(sh, 2027, "RACE")!, /DTSTART:20270418T070000Z/);
  assert.equal(ics(sh, 2027, "SQ"), null);
  assert.match(bj("2026-12-31", "20:00"), /1(?:月|\/)1(?:日| )/);
  assert.deepEqual(sh.sessions[0], ["FP1", "2027-04-16", "05:30"]);
});
test("OBS02 no previous-year substitution, race-specific snapshots and constructor separation", () => {
  assert.deepEqual(season.ds, []);
  assert.deepEqual(season.ts, []);
  assert.deepEqual(stable.ds[0].slice(0, 3), ["1", "kimi-antonelli", 442]);
  assert.equal(abu.ts[0][1], "mercedes");
});
test("OBS03 immutable profiles and real roster joins", () => {
  assert(archive.profiles.drivers["max-verstappen"]);
  assert(archive.seasons["circuits:shanghai"].includes(2025));
  assert(
    stable.roster.some(
      (r) =>
        r[0] === "max-verstappen" && r[1] === "red-bull" && r[2].includes(23),
    ),
  );
});
test("OBS04 final/vs grid/qualifying; no invented intermediate releases", () => {
  assert.equal(j("2024").races[4].winners[0], "max-verstappen");
  assert.equal(j("2025").races[1].winners[0], "oscar-piastri");
  assert.deepEqual(sh.winners, []);
  assert.equal(
    historical.results.RACE.find((x) => x[1] === "esteban-ocon")[0],
    "5",
  );
  assert.equal(historical.results.RACE.filter((x) => x[0] === "DSQ").length, 3);
  assert.equal(abu.grid.find((x) => x[1] === "max-verstappen")[0], "4");
  assert.equal(abu.results.RACE[0][8], 58);
  assert.equal(abu.results.RACE[0][4], "1:27:36.635");
  assert.deepEqual(abu.results.QUALIFYING[0].slice(1, 2), ["isack-hadjar"]);
});
test("OBS05 fastest lap and valid/invalid segment projection have separate fields", () => {
  assert.equal(abu.fast[0][3], "1:27.335");
  const [x] = normalize("laps", [
    { session_key: 11436, lap_duration: 81.5, duration_sector_1: 27 },
  ]);
  assert.equal(x.duration_sector_2, null);
  assert.equal(x.lap_duration, 81.5);
});
test("OBS06/07/08/09 research fields filtered by session, immutable field list, DRS null ≠ off", () => {
  for (const ep of [
    "position",
    "intervals",
    "location",
    "car_data",
    "weather",
  ]) {
    const v = normalize(ep, [
      { session_key: 1 },
      {
        session_key: 11436,
        date: "2025-01-01T12:00:00Z",
        driver_number: 12,
        gap_to_leader: "+1 LAP",
        x: 12,
        y: 9,
        throttle: 0,
        drs: null,
        air_temperature: 20,
        track_temperature: 25,
      },
    ]);
    assert.equal(v.length, 1);
    const [f] = toFrames(ep, 11436, "Y/R/S", v);
    assert(f);
    if (ep === "car_data") {
      assert.equal(f.values.drs, null);
      assert.equal(f.values.throttle, 0);
    }
    if (ep === "weather") {
      assert.equal(f.values.airC, 20);
      assert.equal(f.values.trackC, 25);
    }
    if (ep === "intervals") assert.equal(f.values.leader, "+1 LAP");
  }
});
test("OBS10 forecasts cannot masquerade as measured track data; no external call or distant forecasts", () => {
  assert.equal(
    forecast("2027-04-18T10:00Z", "2027-01-01T10:00Z", 216, 20),
    null,
  );
  assert.deepEqual(
    forecast("2027-01-02T10:00Z", "2027-01-01T10:00Z", 216, 18),
    { airC: 18, trackC: null },
  );
  assert.equal(
    ForecastReader(
      {
        properties: {
          timeseries: [
            {
              time: "2027-01-02T10:00Z",
              data: { instant: { details: { air_temperature: 16 } } },
            },
          ],
        },
      },
      "2027-01-02T10:00Z",
      "2027-01-01T10:00Z",
    )?.airC,
    16,
  );
});
test("OBS11/12 stint/independent pit units and null stationary kept; finite pit facts real", () => {
  const v = normalize("stints", [
    { session_key: 11436, lap_start: 4, lap_end: 17, tyre_age_at_start: 0 },
  ])[0];
  assert.equal(v.tyre_age_at_start, 0);
  assert.equal(v.compound, null);
  assert.deepEqual(
    rows(abu.pit, "pit")
      .filter((x) => x.driverId === "max-verstappen")
      .map((x) => [x.lap, x.timeMillis]),
    [
      [14, 21464],
      [34, 21884],
    ],
  );
  assert.equal(
    normalize("pit", [{ session_key: 11436, lane_duration: 28 }])[0]
      .stop_duration,
    null,
  );
});
test("OBS13/14/15 investigation is not a penalty; exchanges not net passes; radio never exports media", () => {
  assert.equal(
    normalize("race_control", [
      {
        session_key: 11436,
        category: "investigation",
        decision: "disqualified",
      },
    ])[0].decision,
    undefined,
  );
  const r = normalize("team_radio", [
    {
      session_key: 11436,
      driver_number: 9,
      date: "2026-01-01T00:00Z",
      recording_url: "secret",
      transcript: "secret",
    },
  ])[0];
  assert(!JSON.stringify(r).includes("secret"));
  assert.deepEqual(toFrames("team_radio", 11436, "x", [r])[0].values, {
    count: 1,
  });
  assert.equal(
    toFrames("overtakes", 1, "x", [
      {
        session_key: 1,
        date: "2026-01-01T00:00Z",
        overtaking_driver_number: 3,
        overtaken_driver_number: 63,
      },
    ])[0].values.cause,
    null,
  );
});
test("OBS16/17 controlled source inputs, withdrawals, expiry and no publication of synthetic legal record", () => {
  assert.equal(
    legalRecord(
      {
        id: "D1",
        ref: "https://www.fia.com/documents",
        kind: "upgrade",
        published: "2026-01-01",
        facts: { count: 2 },
        scope: "research",
      },
      "public",
    ),
    null,
  );
  const rs = [
    {
      id: "synthetic",
      action: "issue" as const,
      published: "2026-01-01",
      expires: "2026-12-01",
      points: 2,
    },
    {
      id: "synthetic",
      action: "withdraw" as const,
      published: "2026-04-01",
      expires: "2026-12-01",
      points: 0,
    },
  ];
  assert.equal(activePenalties(rs, "2026-02-01").length, 1);
  assert.equal(activePenalties(rs, "2026-04-02").length, 0);
  assert.equal(activePenalties(rs.slice(0, 1), "2027-01-01").length, 0);
});
test("OBS18 comparison reflects true participants, wins/poles not empty default", () => {
  const a = stats(
    raceClassifications({
      year: 2026,
      release: stable.release,
      detail: { "23": abu },
    }),
    "max-verstappen",
    "driverId",
  );
  assert.equal(a.wins, 1);
  assert.equal(a.podiums, 1);
  assert.equal(a.poles, 0);
});
test("OBS19 time, visibility and session guard; unknown or revoked grant denied", () => {
  const frames = [
    {
      session: "s",
      stamp: 5,
      car: "9",
      type: "position",
      values: { place: 2 },
    },
    {
      session: "s",
      stamp: 9,
      car: "9",
      type: "position",
      values: { place: 1 },
    },
  ];
  const f = {
    key: "s",
    mode: "replay" as const,
    source: "original test",
    frames,
    asOf: 10,
  };
  const g = {
    key: "s",
    region: "CN" as const,
    from: 1,
    expires: 20,
    scope: "isolated-test" as const,
    reference: "synthetic only",
  };
  assert.equal(bindFeed(f, "s", g, "isolated-test", 21), null);
  assert.equal(
    bindFeed(f, "s", { ...g, scope: "licensed-public" }, "licensed-public", 9),
    null,
  );
  assert.equal(publishedFeed("s"), null);
  assert.equal(
    atTime(bindFeed(f, "s", g, "isolated-test", 10)!.frames, "s", 8).length,
    1,
  );
  assert.equal(
    bindFeed(
      { ...f, frames: [{ ...frames[0], session: "other" }] },
      "s",
      g,
      "isolated-test",
      9,
    ),
    null,
  );
});
test("OBS20 same stint, sample threshold, unknown & compromised laps excluded; geometry alignment", () => {
  const s = Array.from({ length: 6 }, (_, i) => ({
    session: "S1",
    car: "R",
    lap: i + 1,
    sec: 93 + i / 10,
    compound: "MEDIUM",
    age: i,
    stint: 1,
    flag: i === 2 ? "SC" : "GREEN",
    deleted: i === 3,
    inPit: i === 4,
    outPit: false,
    traffic: 2,
  }));
  const options = {
    session: "S1",
    car: "R",
    compound: "MEDIUM",
    minAge: 0,
    maxAge: 10,
    clearGap: 1,
  };
  const v = cleanPace(s, options);
  assert.equal(v.n, 3);
  assert.equal(v.medianSeconds, 93.1);
  assert.equal(cleanPace(s.slice(0, 2), options).medianSeconds, null);
  assert.equal(
    compareLines(
      [{ layout: "a", d: 1, v: 3 }],
      [{ layout: "b", d: 1, v: 2 }],
      1,
    ),
    null,
  );
  assert.equal(
    compareLines(
      [
        { layout: "a", d: 1, v: 3 },
        { layout: "a", d: 3, v: 5 },
      ],
      [{ layout: "a", d: 2, v: 2 }],
      2,
    ),
    2,
  );
});
test("OBS21 strategy, score, ties and invalid domains", () => {
  assert.equal(strategic(10, 3, 70, 80, 16), 786);
  assert.equal(strategic(10, 11, 70, 80, 16), null);
  assert.equal(project(2026, "RACE", 1, "lt25"), 6);
  assert.equal(project(2027, "SPRINT", 1, "lt50"), 0);
  assert.equal(project(2025, "SPRINT", 5, "full"), 4);
  assert.equal(project(1955, "RACE", 1, "full"), null);
  assert.match(verdict(5, 5), /同分/);
});
test("all 18 historical endpoints are flag-only and unexpected shapes fail", async () => {
  assert.equal(endpoints.length, 18);
  for (const ep of endpoints) assert.throws(() => normalize(ep, {}));
  const r = await probe(
    "starting_grid",
    async () => new Response("", { status: 404 }),
  );
  assert.equal(r.status, 404);
});
test("immutable public fetch gates cover transport, malformed data, resource scope, stale and revoke", async () => {
  const f = async (u) => new Response(readFileSync("public" + u));
  const opts = { force: true, fetcher: f };
  assert.equal((await readFacts("2027.json", opts)).quality, "scheduled");
  for (const code of [429, 500]) {
    const r = await readFacts("2027.json", {
      force: true,
      fetcher: async () => new Response(null, { status: code }),
    });
    assert.equal(r.quality, "stale");
  }
  assert.equal(
    (
      await readFacts("2026.json", {
        force: true,
        fetcher: async () => new Response("{}"),
      })
    ).status,
    "temporary_error",
  );
  assert.equal(
    (await readFacts("2027.json", { ...opts, permitted: () => false })).status,
    "license_required",
  );
  assert.equal(
    (
      await readFacts("2027.json", {
        force: true,
        fetcher: async () => new Response(null, { status: 404 }),
      })
    ).status,
    "not_covered",
  );
  assert.equal(
    (
      await readFacts("2026.json", {
        force: true,
        fetcher: async () => new Response(null, { status: 403 }),
      })
    ).status,
    "license_required",
  );
  assert.equal(
    (await readFacts("../research.json", opts)).status,
    "license_required",
  );
});

import { eventStatus, mapCar, effectiveStint } from "../../sport/permissions";
test("revised, cancelled and unconfirmed states never inferred from date; same venue != same race", () => {
  const identity = {
    series: "f1" as const,
    season: 2027,
    round: 5,
    raceId: 1177,
    kind: "RACE",
  };
  assert.equal(eventStatus({ date: "2001-01-01" }, [], identity), "scheduled");
  assert.equal(
    eventStatus({ date: "2001-01-01", cancelled: true }, [], identity),
    "cancelled",
  );
  assert.equal(
    eventStatus(
      { date: "2001-01-01" },
      [
        {
          identity: { ...identity, season: 2025 },
          state: "active",
          at: "2027-04-18",
        },
      ],
      identity,
    ),
    "scheduled",
  );
  assert.equal(
    eventStatus(
      { date: "2027-01-01" },
      [
        { identity, state: "provisional", at: "2027-01-01" },
        { identity, state: "revised", at: "2027-01-02" },
      ],
      identity,
    ),
    "revised",
  );
  const map = [
    { id: "X", number: "1", season: 2025, session: "S", team: "Blue" },
    { id: "Y", number: "1", season: 2026, session: "S", team: "Red" },
  ];
  assert.equal(mapCar(map, 2026, "S", "1")?.id, "Y");
  assert.equal(mapCar(map, 2026, "T", "1"), null);
  const stint = { startLap: 6, endLap: 15, compound: "S", ageAtStart: 3 };
  assert.deepEqual(effectiveStint([stint], 15), { compound: "S", age: 12 });
  assert.equal(effectiveStint([stint, { ...stint, startLap: 12 }], 14), null);
});
test("observations unavailable until lap/stint end; no mid-lap leakage", () => {
  const f = toFrames("laps", 44, "s", [
    {
      session_key: 44,
      driver_number: 2,
      date_start: "2000-01-01T00:00:00Z",
      lap_duration: 70,
    },
  ])[0];
  assert.equal(f.stamp, Date.UTC(2000, 0, 1) + 70000);
  assert.equal(
    toFrames(
      "stints",
      44,
      "s",
      [{ session_key: 44, driver_number: 2, lap_start: 4, lap_end: 15 }],
      new Map([["2/4", 3000]]),
    ).length,
    0,
  );
});
test("identical requests share transfer, individual cancel is not a network error, last cancellation aborts", async () => {
  const { createSharedFacts } = await import("../../sport/data");
  let count = 0;
  const signals: AbortSignal[] = [];
  const waiter: ((v: {
    status: "available";
    quality: "confirmed";
    payload: null;
    source: string;
    warning: string;
  }) => void)[] = [];
  const read = createSharedFacts((_file, opts) => {
    count++;
    signals.push(opts?.signal!);
    return new Promise((r) => waiter.push(r));
  });
  const a = new AbortController(),
    b = new AbortController();
  const one = read("2024.json", { signal: a.signal }),
    two = read("2024.json", { signal: b.signal });
  assert.equal(count, 1);
  a.abort();
  await assert.rejects(one, { name: "AbortError" });
  assert.equal(signals[0].aborted, false);
  waiter[0]({
    status: "available",
    quality: "confirmed",
    payload: null,
    source: "fixture",
    warning: "",
  });
  assert.equal((await two).status, "available");
  const c = new AbortController();
  const three = read("2025.json", { signal: c.signal });
  c.abort();
  await assert.rejects(three, { name: "AbortError" });
  assert.equal(signals[1].aborted, true);
});
test("scope rejected before normalization; known race is meeting 1302; unauthenticated snapshots clear on 401/403", async () => {
  assert.deepEqual(normalize("laps", [{ lap_number: 1 }]), []);
  assert.deepEqual(
    normalize("meetings", [{ meeting_key: 1302 }, { meeting_key: 0 }]).map(
      (x) => x.meeting_key,
    ),
    [1302],
  );
  for (const status of [401, 403, 404, 500, 429]) {
    const res = await readFacts("1951.json", {
      force: true,
      fetcher: async () =>
        new Response("", { status, headers: { "Retry-After": "45" } }),
    });
    assert.equal(res.payload, null);
    assert.equal(
      res.status,
      status < 404
        ? "license_required"
        : status === 404
          ? "not_covered"
          : "temporary_error",
    );
    if (status === 429) assert.match(res.warning, /45/);
  }
});
test("A1 F4 all original no-start classification records do not masquerade as retirements", () => {
  const template = raceClassifications({
    year: 2026,
    release: stable.release,
    detail: { "23": abu },
  })[0];
  const r = (
    positionText: string,
    laps: number | null,
    reasonRetired: string | null,
  ) => ({
    ...template,
    driverId: "synthetic",
    constructorId: "fiction",
    positionText,
    laps,
    reasonRetired,
    time: null,
  });
  const x = [
    r("EX", null, "exclude"),
    r("DNP", 0, "never participated"),
    r("DNPQ", null, "never qualified"),
    r("DNS", 0, "no start"),
    r("DNQ", null, "no qualification"),
    r("DSQ", 10, "not a retirement"),
    r("DSQ", null, "unclear start"),
    r("DNF", 0, "first corner"),
    r("12", 22, "classified retirement"),
    r("1", 50, null),
  ].map((r, i) => ({ ...r, raceKey: "2026/" + (i + 1) }));
  for (const [id, k] of [
    ["synthetic", "driverId"],
    ["fiction", "constructorId"],
  ] as const) {
    const v = stats(x, id, k);
    assert.equal(v.starts, 4);
    assert.equal(v.retirements, 2);
    assert.equal(v.dsq, 2);
    assert.equal(v.unknownStarts, 1);
  }
  const own = raceClassifications(j("2000-sessions"));
  const h = stats(own, "nick-heidfeld", "driverId");
  assert.equal(h.starts, 16);
  assert.equal(h.retirements, 11);
  let count = 0;
  for (const file of readdirSync(base).filter((f) =>
    /-sessions\.json$/.test(f),
  )) {
    const seasons = JSON.parse(readFileSync(base + file, "utf8"));
    for (const row of raceClassifications(seasons))
      if (
        ["EX", "DNP", "DNPQ", "DNS", "DNQ", "WD", "DNA"].includes(
          String(row.positionText),
        ) &&
        row.reasonRetired != null
      ) {
        count++;
        for (const k of ["driverId", "constructorId"] as const) {
          const v = stats([row], String(row[k]), k);
          assert.equal(v.starts, 0);
          assert.equal(v.retirements, 0);
        }
      }
  }
  assert(count > 10);
});
test("A1 F1 reconstruct tower by session, car and time; 100 unrelated samples cannot remove known race state", async () => {
  const { towerAt } = await import("../../sport/analysis");
  const f = (
    stamp: number,
    car: string,
    type: string,
    values: any,
    session = "s",
  ) => ({ stamp, car, type, values, session });
  let fs = [
    f(0, "A", "position", { place: 1 }),
    f(0, "B", "position", { place: 2 }),
    f(0, "B", "intervals", { ahead: 2.3, leader: 2.3 }),
    f(1, "B", "lap", { lap: 1, seconds: 90 }),
    f(2, "B", "stint", { compound: "SOFT", startLap: 1, endLap: 10 }),
    f(3, "B", "pit", { lap: 10, laneSec: 21, stationarySec: 2.2 }),
    f(101, "B", "intervals", { ahead: null, leader: null }),
    f(50, "B", "position", { place: 99 }, "other"),
  ];
  for (let i = 1; i <= 100; i++)
    fs.push(f(i, i % 2 ? "A" : "B", "telemetry", { speed: 200 + i }));
  const end = towerAt(fs, "s", 100);
  assert.equal(end.length, 2);
  assert.equal(end[1].place, 2);
  assert.equal(end[1].ahead, 2.3);
  assert.equal(end[1].lastLap, 90);
  assert.equal(end[1].compound, "SOFT");
  assert.equal(end[1].stationarySec, 2.2);
  const before = towerAt(fs, "s", 0);
  assert.equal(before[1].pitLap, null);
  assert.equal(before[1].lastLap, null);
  assert.equal(towerAt(fs, "s", 101)[1].ahead, null);
  assert.equal(towerAt(fs, "s", -1).length, 0);
});
test("A1 F3 retry after actual time and stale identity; explicit 403 evicts existing payload", async () => {
  let now = 10000,
    count = 0;
  const f = async (u: string) => {
    count++;
    return new Response(readFileSync("public" + u));
  };
  const opts = { force: true, now: () => now, fetcher: f as typeof fetch };
  assert.equal((await readFacts("1956.json", opts)).quality, "confirmed");
  const stale = await readFacts("1956.json", {
    ...opts,
    fetcher: async () =>
      new Response(null, { status: 429, headers: { "Retry-After": "2" } }),
  });
  assert.equal(stale.quality, "stale");
  assert.equal(stale.retryAt, 12000);
  const denied = await readFacts("1956.json", opts);
  assert.equal(denied.quality, "stale");
  assert.equal(count, 1);
  now = 12000;
  assert.equal((await readFacts("1956.json", opts)).quality, "confirmed");
  assert.equal(count, 2);
  const forbidden = await readFacts("1956.json", {
    ...opts,
    fetcher: async () => new Response(null, { status: 403 }),
  });
  assert.equal(forbidden.payload, null);
});

test("A1 F4 legitimate sharing & distinct race/car scopes", () => {
  const rosier = stats(
    raceClassifications(j("1950-sessions")),
    "louis-rosier",
    "driverId",
  );
  assert.equal(rosier.starts, 6);
  assert.equal(rosier.gridConfirmed, 6);
  assert(rosier.withShared > 0);
  const lotus = stats(
    raceClassifications(j("1964-sessions")),
    "lotus",
    "constructorId",
  );
  assert.equal(lotus.starts, 46);
  assert.equal(lotus.retirements, 24);
  const indianapolis = raceClassifications(j("1954-sessions")).filter(
    (x) => x.raceKey === "1954/2",
  );
  for (const id of [
    "jimmy-davies",
    "marshall-teague",
    "bob-scott",
    "george-fonder",
  ]) {
    const v = stats(indianapolis, id, "driverId");
    assert.equal(v.starts, 1);
    assert.equal(v.gridConfirmed, 0);
    assert.equal(v.withShared, 1);
  }
  const cross = indianapolis.filter((x) => x.driverId === "bob-scott");
  assert.equal(new Set(cross.map((x) => x.constructorId)).size, 2);
  assert.equal(stats(cross, "bob-scott", "driverId").starts, 1);
  const sharedVictory = raceClassifications(j("1951-sessions")).filter(
    (r) => r.raceKey === "1951/4",
  );
  assert.equal(stats(sharedVictory, "alfa-romeo", "constructorId").wins, 1);
  assert.equal(stats(sharedVictory, "juan-manuel-fangio", "driverId").wins, 1);
});
test("A1 F4 unidentified vehicles and DSQ unknown do not inflate confirmed starts", () => {
  const primary: RaceClassification = {
    raceKey: "1950/1",
    driverId: "A",
    constructorId: "T",
    driverNumber: "8",
    positionText: "DNF",
    reasonRetired: "engine",
    polePosition: false,
    laps: 4,
    time: null,
    sharedCar: false,
    initialGrid: true,
  };
  const share = {
    ...primary,
    driverId: "B",
    laps: null,
    reasonRetired: null,
    initialGrid: false,
    sharedCar: true,
  };
  assert.equal(stats([primary, share], "T", "constructorId").starts, 1);
  assert.equal(stats([primary, share], "T", "constructorId").retirements, 1);
  assert.equal(stats([share], "B", "driverId").starts, 1);
  const unknown = { ...share, driverNumber: null, positionText: "DSQ" };
  assert.equal(stats([unknown], "T", "constructorId").starts, 0);
  assert.equal(stats([unknown], "T", "constructorId").unidentified, 1);
  assert.equal(stats([unknown], "B", "driverId").unknownStarts, 1);
  assert.equal(stats([share, unknown], "B", "driverId").unknownStarts, 0);
  assert.throws(
    () => stats([{ ...primary, raceKey: "" }], "T", "constructorId"),
    /race identity/,
  );
});
import { relations, relationLabel } from "../../sport/relations";
import {
  standingChoices,
  trendMatch,
  comparisonRows,
} from "../../sport/standingIdentity";
import { bjDate, plannedNext, countdown } from "../../sport/calendar";
import { winnerLabel } from "../../sport/data";
test("A2-1 all classified relations, substitute, DNS/DSQ and only-nominated/test", () => {
  const rs = relations(j("2024"), j("2024-sessions"));
  const col = rs.filter(
    (r) =>
      r.driver === "franco-colapinto" &&
      r.team === "williams" &&
      r.records.some((x) => x.session === "RACE"),
  );
  assert.deepEqual(
    col.map((r) => r.round).sort((a, b) => a - b),
    [16, 17, 18, 19, 20, 21, 22, 23, 24],
  );
  assert.match(relationLabel(col.find((r) => r.round === 16)!), /12/);
  const bear = rs.filter(
    (r) =>
      r.driver === "oliver-bearman" &&
      r.records.some((x) => x.session === "RACE"),
  );
  assert.deepEqual([...new Set(bear.map((r) => r.team))].sort(), [
    "ferrari",
    "haas",
  ]);
  let actual = 0;
  for (const file of readdirSync(base).filter((f) =>
    /-sessions\.json$/.test(f),
  )) {
    const b = JSON.parse(readFileSync(base + file, "utf8")),
      s = j(String(b.year)),
      rs = relations(s, b);
    const lookup = new Map(
      rs.map((r) => [JSON.stringify([r.round, r.driver, r.team]), r]),
    );
    for (const [round, d] of Object.entries(b.detail) as any)
      for (const row of rows(d.results.RACE, "sessions")) {
        actual++;
        assert(
          lookup
            .get(JSON.stringify([+round, row.driverId, row.constructorId]))
            ?.records.some(
              (x) => x.session === "RACE" && x.status === row.positionText,
            ),
        );
      }
  }
  assert.equal(actual, 27797);
  const eq = relations(j("2025"), j("2025-sessions")).find(
    (r) => r.round === 2 && r.driver === "charles-leclerc",
  )!;
  assert.match(relationLabel(eq), /取消资格/);
  const dn = relations(j("2000"), j("2000-sessions")).find((r) =>
    r.records.some((x) => x.session === "RACE" && x.status === "DNS"),
  )!;
  assert.match(relationLabel(dn), /未发车/);
  const shared = relations(j("1954"), j("1954-sessions")).find(
    (r) => r.driver === "bob-scott" && r.round === 2,
  )!;
  assert.match(relationLabel(shared), /共享驾驶/);
  assert(
    relations(season, j("2027-sessions")).every((r) => r.records.length === 0),
  );
  assert(
    j("2024").roster.some(
      (r) => r[0] === "felipe-drugovich" && r[3] === true && r[2].length === 0,
    ),
  );
});
test("A2-2 exact final and per-round points identities; unresolved final rows are separate", () => {
  const s = j("1983"),
    book = j("1983-sessions"),
    lis = rows(s.ts, "ts"),
    entries = standingChoices(lis, "ts");
  const lotus = entries.filter((e) => e.entity === "lotus");
  assert.equal(new Set(lotus.map((x) => x.id)).size, 2);
  for (const e of lotus) {
    const last = trendMatch(e, rows(book.detail["15"].ts, "ts"));
    assert.equal(last?.points, e.engine === "renault" ? 11 : 1);
  }
  const all = standingChoices(lis, "ts", raceClassifications(book)),
    aggregate = all.find((x) => x.id === "lotus")!;
  assert(aggregate.aggregate);
  assert.equal(aggregate.row, null);
  assert.equal(
    stats(
      comparisonRows(aggregate, raceClassifications(book))!,
      "lotus",
      "constructorId",
    ).starts,
    stats(raceClassifications(book), "lotus", "constructorId").starts,
  );
  assert(
    all
      .filter((e) => e.entity === "lotus" && !e.aggregate)
      .every((e) =>
        comparisonRows(e, raceClassifications(book))!.every(
          (r) => r.engineManufacturerId === e.engine,
        ),
      ),
  );
  const ancient = standingChoices(rows(j("2018").ts, "ts"), "ts").filter(
    (x) => x.entity === "force-india",
  );
  assert.equal(new Set(ancient.map((x) => x.id)).size, 2);
  assert(
    ancient.every(
      (x) =>
        x.ambiguous &&
        trendMatch(x, rows(j("2018-sessions").detail["21"].ts, "ts")) ===
          null &&
        comparisonRows(x, []) === null,
    ),
  );
  assert.deepEqual(
    ancient.map((x) => x.row?.points).sort((a, b) => Number(a) - Number(b)),
    [0, 52],
  );
});
test("A2-3 Beijing date rollover and strictly future next session", () => {
  const mex = season.races[19];
  assert.equal(bjDate(mex.date, mex.time), "2027-11-01");
  const qat = j("2025").races.find((r: any) => r.grandPrixId === "qatar");
  assert.notEqual(
    bjDate(qat.date, qat.time)?.slice(5, 7),
    qat.date.slice(5, 7),
  );
  assert.equal(bjDate("2027-04-18", null), "2027-04-18");
  const before = Date.parse("2027-04-18T06:59:00Z"),
    next = plannedNext(season.races, before)!;
  assert.equal(next.race.round, 5);
  assert.equal(next.session[0], "RACE");
  assert.equal(countdown(next.at, before), "0天 00:01:00");
  assert.notEqual(plannedNext(season.races, before + 120000)?.race.round, 5);
  assert.equal(
    plannedNext(
      [{ ...sh, classified: false, sessions: [["RACE", "2027-04-18", null]] }],
      before,
    ),
    null,
  );
});
test("A2-4 co-classified first placed drivers retained in all three source races", () => {
  for (const [year, round, ids] of [
    [1951, 4, ["luigi-fagioli", "juan-manuel-fangio"]],
    [1956, 1, ["luigi-musso", "juan-manuel-fangio"]],
    [1957, 5, ["tony-brooks", "stirling-moss"]],
  ] as const) {
    const r = j(String(year)).races.find((r: any) => r.round === round);
    assert.deepEqual(r.winners, ids);
    assert.match(winnerLabel(r), /共同第1/);
  }
  assert.equal(j("2025").races[1].winners.length, 1);
  assert.deepEqual(sh.winners, []);
});
test("A3-01 exchange participant identity, exact time, true global observations and independent interval units", async () => {
  const { eventVisibleFor } = await import("../../sport/analysis");
  const key = "synthetic-exchange/98765",
    stamp = Date.parse("2000-01-01T00:00:20.123Z"),
    raw = {
      session_key: 98765,
      date: "2000-01-01T00:00:20.123Z",
      overtaking_driver_number: 3,
      overtaken_driver_number: 63,
      position: 3,
    };
  const event = toFrames(
    "overtakes",
    98765,
    key,
    normalize("overtakes", [raw], 98765),
  )[0];
  assert.equal(event.car, "3");
  assert.deepEqual(event.values, {
    exchangeFrom: "3",
    exchangeTo: "63",
    exchangePosition: 3,
    cause: null,
  });
  const interval = {
    session: key,
    stamp,
    car: "3",
    type: "intervals",
    values: { ahead: 3.25, leader: 4 },
  };
  const world = [
    { session: key, stamp, car: "", type: "weather", values: { airC: 26 } },
    {
      session: key,
      stamp,
      car: "",
      type: "control",
      values: { flag: "GREEN" },
    },
  ];
  const frames = [event, interval, ...world];
  const g = {
    key,
    region: "CN" as const,
    from: stamp - 10,
    expires: stamp + 100,
    scope: "isolated-test" as const,
    reference: "test",
  };
  const rawFeed = {
    key,
    mode: "replay" as const,
    asOf: stamp,
    source: "controlled",
    frames,
  };
  const bound = bindFeed(rawFeed, key, g, "isolated-test", stamp)!;
  assert(bound);
  assert.equal(atTime(bound.frames, key, stamp - 1).length, 0);
  assert.deepEqual(
    ["", "3", "63", "81"].map(
      (c) =>
        atTime(bound.frames, key, stamp, c).filter((f) => f.type === "exchange")
          .length,
    ),
    [1, 1, 1, 0],
  );
  assert.equal(
    atTime(bound.frames, key, stamp, "81").filter(
      (f) => f.type === "weather" || f.type === "control",
    ).length,
    2,
  );
  assert.equal(
    atTime(bound.frames, key, stamp, "3").find((f) => f.type === "intervals")
      ?.values.ahead,
    3.25,
  );
  assert.equal(atTime(bound.frames, "other", stamp).length, 0);
  assert.equal(
    toFrames("overtakes", 98765, key, [
      { ...raw, overtaken_driver_number: null },
    ]).length,
    0,
  );
  assert.equal(
    toFrames("overtakes", 98765, key, [{ ...raw, overtaken_driver_number: 3 }])
      .length,
    0,
  );
  assert.equal(
    bindFeed(
      { ...rawFeed, frames: [{ ...event, car: "81" }] },
      key,
      g,
      "isolated-test",
      stamp,
    ),
    null,
  );
  assert(!eventVisibleFor(event, "81"));
  assert.equal(publishedFeed(key, stamp), null);
});
test("A3-02 independent lap sample identity; idempotent retransmit, conflict and segment boundaries", async () => {
  const { paceSamples } = await import("../../sport/feed");
  const opts = {
    session: "s",
    car: "3",
    compound: "MEDIUM",
    minAge: 0,
    maxAge: 20,
    clearGap: 1,
  };
  const lap = (i: number, sec = 80 + i) => ({
    session: "s",
    car: "3",
    lap: i,
    sec,
    compound: "MEDIUM",
    age: i,
    stint: 1,
    flag: "GREEN",
    deleted: false,
    inPit: false,
    outPit: false,
    traffic: 4,
    s1: 25,
    s2: 30,
    s3: sec - 55,
    completedAt: i * 1000,
  });
  const a = lap(1),
    b = lap(2),
    c = lap(3);
  const repeat = cleanPace([a, a, { ...a }], opts);
  assert.equal(repeat.n, 1);
  assert.equal(repeat.duplicateReceipts, 2);
  assert.equal(repeat.medianSeconds, null);
  const clean = cleanPace([a, b, c, a], opts);
  assert.equal(clean.n, 3);
  assert.equal(clean.medianSeconds, 82);
  assert.equal(clean.stintSecondsPerLap, 1);
  const conflict = cleanPace([a, { ...a, sec: 90 }, b, c], opts);
  assert.equal(conflict.n, 2);
  assert.equal(conflict.conflictingLaps, 1);
  assert.equal(conflict.medianSeconds, null);
  const deleted = cleanPace(
    [a, { ...a, deleted: true, sec: null, completedAt: null }, b, c],
    opts,
  );
  assert.equal(deleted.conflictingLaps, 1);
  assert.equal(deleted.n, 2);
  const partial = {
    ...a,
    sec: null,
    s2: null,
    s3: null,
    completedAt: null,
    flag: null,
  };
  const notMerged = cleanPace(
    [partial, { ...partial, sec: 81, traffic: null }, b, c],
    opts,
  );
  assert.equal(notMerged.n, 2);
  assert.equal(cleanPace([a, partial, b, c], opts).n, 3); // compatible sector observation is not a separate sample
  const sectorConflict = cleanPace([a, { ...partial, s1: 29 }, b, c], opts);
  assert.equal(sectorConflict.conflictingLaps, 1);
  assert.equal(sectorConflict.n, 2);
  const bad = cleanPace(
    [
      a,
      { ...b, lap: 0 },
      { ...b, lap: NaN },
      { ...a, car: "63" },
      { ...a, session: "other" },
    ],
    opts,
  );
  assert.equal(bad.n, 1);
  assert.equal(bad.unidentifiedRows, 2);
  const frames = [a, b, c, a].map((r) => ({
    session: r.session,
    car: r.car,
    stamp: r.completedAt,
    type: "lap",
    values: {
      lap: r.lap,
      seconds: r.sec,
      compound: r.compound,
      age: r.age,
      stint: r.stint,
      flag: r.flag,
      deleted: r.deleted,
      inPit: r.inPit,
      outPit: r.outPit,
      traffic: r.traffic,
      s1: r.s1,
      s2: r.s2,
      s3: r.s3,
    },
  }));
  const raw = {
    key: "s",
    mode: "replay" as const,
    source: "test",
    asOf: 4000,
    frames,
  };
  const feed = bindFeed(
    raw,
    "s",
    {
      key: "s",
      region: "CN",
      from: 1,
      expires: 5000,
      scope: "isolated-test",
      reference: "synthetic",
    },
    "isolated-test",
    4000,
  )!;
  const sample = paceSamples(feed, "s");
  assert.equal(sample.laps.length, 4);
  assert.equal(cleanPace(sample.laps, opts).n, 3);
  assert.equal(paceSamples(feed, "other").laps.length, 0);
});

test("A3-02 R1: same compatible receipt multiset retains complete stint observations in every permutation", () => {
  const opts = {
    session: "synthetic-order",
    car: "3",
    compound: "MEDIUM",
    minAge: 0,
    maxAge: 20,
    clearGap: 1,
  };
  const lap = (i: number): import("../../sport/analysis").Observation => ({
    session: opts.session,
    car: opts.car,
    lap: i,
    sec: 80 + i,
    compound: "MEDIUM",
    age: i,
    stint: 1,
    flag: "GREEN",
    deleted: false,
    inPit: false,
    outPit: false,
    traffic: 4,
    s1: 25,
    s2: 30,
    s3: 25 + i,
    completedAt: i * 1000,
  });
  const a = lap(1),
    b = lap(2),
    c = lap(3);
  const noStint = { ...a, stint: null };
  function* permutations<T>(source: T[]): Generator<T[]> {
    if (!source.length) yield [];
    for (let i = 0; i < source.length; i++)
      for (const tail of permutations(source.filter((_, j) => i !== j)))
        yield [source[i], ...tail];
  }
  const complete = cleanPace([a, b, c, a], opts);
  assert.equal(complete.n, 3);
  assert.equal(complete.medianSeconds, 82);
  assert.equal(complete.stintSecondsPerLap, 1);
  // Same group has both a fully usable receipt and an incomplete but
  // compatible receipt. Retransmission still weighs once.
  for (const order of permutations([noStint, a, b, c, a]))
    assert.deepEqual(cleanPace(order, opts), complete);

  // A separate partial receipt with a known stint is not enough if it
  // lacks an independently valid completed/eligible lap observation.
  const fragment = { ...a, sec: null, completedAt: null, flag: null };
  const medianOnly = cleanPace([noStint, b, c], opts);
  assert.equal(medianOnly.n, 3);
  assert.equal(medianOnly.medianSeconds, 82);
  assert.equal(medianOnly.stintSecondsPerLap, null);
  for (const order of permutations([noStint, fragment, b, c]))
    assert.deepEqual(cleanPace(order, opts), medianOnly);

  // The completeness preference must never override a known conflict.
  const conflicting = { ...a, stint: 2 };
  const excluded = cleanPace([a, conflicting, b, c], opts);
  assert.equal(excluded.n, 2);
  assert.equal(excluded.conflictingLaps, 1);
  assert.equal(excluded.stintSecondsPerLap, null);
  for (const order of permutations([noStint, a, conflicting, b, c]))
    assert.deepEqual(cleanPace(order, opts), excluded);

  // All same-duration slopes have a deterministic zero, not +/-0 from
  // receipt order; chronological lap identity is stable even at ties.
  const flat = [a, b, c].map((r) => ({ ...r, sec: 81, s3: 26 }));
  const expected = cleanPace(flat, opts);
  assert.equal(expected.stintSecondsPerLap, 0);
  for (const order of permutations(flat))
    assert.deepEqual(cleanPace(order, opts), expected);
});
