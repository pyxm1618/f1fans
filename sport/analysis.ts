// Only facts applicable to the chosen session enter a calculation. Null is never zero.
import { effectiveStint } from "./permissions";
export type Observation = {
  session: string;
  car: string;
  lap: number;
  sec: number | null;
  compound: string | null;
  age: number | null;
  stint: number | null;
  flag: string | null;
  deleted: boolean | null;
  inPit: boolean | null;
  outPit: boolean | null;
  traffic: number | null;
  s1?: number | null;
  s2?: number | null;
  s3?: number | null;
  completedAt?: number | null;
};
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
export function median(nums: number[]) {
  if (!nums.length) return null;
  const a = [...nums].sort((x, y) => x - y),
    i = Math.floor(a.length / 2);
  return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
}
export function cleanPace(
  samples: Observation[],
  selector: {
    session: string;
    car: string;
    compound: string;
    minAge: number;
    maxAge: number;
    clearGap: number;
  },
) {
  // Receipt identity is not sample identity. Group only within the selected
  // session/car; distinct, valid lap numbers are the independent units.
  const subset = samples.filter(
    (x) => x.session === selector.session && x.car === selector.car,
  );
  const byLap = new Map<number, Observation[]>();
  let unidentifiedRows = 0,
    duplicateReceipts = 0,
    conflictingLaps = 0;
  for (const r of subset) {
    if (
      !r.session.trim() ||
      !r.car.trim() ||
      !Number.isSafeInteger(r.lap) ||
      r.lap <= 0
    ) {
      unidentifiedRows++;
      continue;
    }
    const group = byLap.get(r.lap) || [];
    group.push(r);
    byLap.set(r.lap, group);
  }
  const fields = [
    "sec",
    "compound",
    "age",
    "stint",
    "flag",
    "deleted",
    "inPit",
    "outPit",
    "traffic",
    "s1",
    "s2",
    "s3",
    "completedAt",
  ] as const;
  const acceptable = (x: Observation) =>
    x.flag === "GREEN" &&
    x.inPit === false &&
    x.outPit === false &&
    x.deleted === false &&
    finite(x.sec) &&
    x.sec > 0 &&
    x.compound === selector.compound &&
    finite(x.age) &&
    x.age >= selector.minAge &&
    x.age <= selector.maxAge &&
    finite(x.traffic) &&
    x.traffic >= selector.clearGap;
  const accepted: Observation[] = [];
  for (const group of byLap.values()) {
    const receipts = new Set(
      group.map((r) => JSON.stringify(fields.map((k) => r[k] ?? null))),
    );
    duplicateReceipts += group.length - receipts.size;
    // No current licensed adapter establishes a trustworthy corrected revision.
    // Order, arrival/completion time, or unsigned version claims do not establish
    // a correction. Conflicting known facts exclude the lap; missing facts are
    // not contradictory, but we never synthesize a complete lap from fragments.
    if (
      fields.some(
        (k) =>
          new Set(
            group.map((r) => r[k]).filter((v) => v !== null && v !== undefined),
          ).size > 1,
      )
    ) {
      conflictingLaps++;
      continue;
    }
    // The median needs an independently acceptable receipt; the trend also
    // needs that same receipt's known stint. Compatible missing fields cannot
    // displace an observation that individually supports both metrics. Once
    // conflicts are excluded, all eligible known metric values agree.
    const complete =
      group.find((r) => acceptable(r) && finite(r.stint)) ??
      group.find(acceptable);
    if (complete) accepted.push(complete);
  }
  // Pair orientation must be stable even for equal durations (signed zero).
  accepted.sort((a, b) => a.lap - b.lap);
  const secs = accepted.map((x) => x.sec as number);
  const slopes: number[] = [];
  for (let i = 0; i < accepted.length; i++)
    for (let j = i + 1; j < accepted.length; j++) {
      const a = accepted[i],
        b = accepted[j];
      if (finite(a.stint) && a.stint === b.stint && a.age !== b.age)
        slopes.push((b.sec! - a.sec!) / (b.age! - a.age!));
    }
  return {
    n: secs.length,
    excluded: byLap.size - secs.length,
    unidentifiedRows,
    duplicateReceipts,
    conflictingLaps,
    medianSeconds: secs.length >= 3 ? median(secs) : null,
    stintSecondsPerLap:
      secs.length >= 3 && slopes.length >= 3 ? median(slopes) : null,
    limitations: "仅观察同胎段变化；燃油、赛道演化和交通未完全控制",
  };
}
export function strategic(
  laps: number,
  stop: number,
  first: number,
  second: number,
  loss: number,
) {
  if (
    !Number.isInteger(laps) ||
    laps < 2 ||
    laps > 500 ||
    !Number.isInteger(stop) ||
    stop < 1 ||
    stop >= laps ||
    ![first, second, loss].every(finite) ||
    first <= 0 ||
    second <= 0 ||
    loss < 0
  )
    return null;
  return stop * first + (laps - stop) * second + loss;
}
export function project(
  year: number,
  event: string,
  rank: number,
  distance: string,
) {
  if (
    ![2025, 2026, 2027].includes(year) ||
    !Number.isInteger(rank) ||
    rank < 1 ||
    rank > 30
  )
    return null;
  const full = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
    sprint = [8, 7, 6, 5, 4, 3, 2, 1];
  // Distance bands assume sufficient uninterrupted green-flag laps unless explicitly noGreen.
  if (
    !["noGreen", "lt25", "lt50", "lt75", "full"].includes(distance) ||
    !["RACE", "SPRINT"].includes(event)
  )
    return null;
  if (distance === "noGreen") return 0;
  if (event === "SPRINT")
    return ["lt25", "lt50"].includes(distance) ? 0 : (sprint[rank - 1] ?? 0);
  const table =
    distance === "lt25"
      ? [6, 4, 3, 2, 1]
      : distance === "lt50"
        ? [13, 10, 8, 6, 5, 4, 3, 2, 1]
        : distance === "lt75"
          ? [19, 14, 12, 10, 8, 6, 4, 3, 2, 1]
          : full;
  return table[rank - 1] ?? 0;
}
export function verdict(a: number, b: number) {
  return a === b
    ? "同分：需按该季规则及历站成绩比较，不能判定领先"
    : a > b
      ? "车手 A 在此假设下积分领先"
      : "车手 B 在此假设下积分领先";
}
export type RaceClassification = {
  raceKey: string;
  driverId: string;
  constructorId: string;
  driverNumber: string | null;
  positionText: string;
  polePosition: boolean | null;
  reasonRetired: string | null;
  laps: number | null;
  time: string | null;
  sharedCar: boolean | null;
  initialGrid: boolean;
  engineManufacturerId?: string | null;
};
const noStart = new Set(["DNS", "DNQ", "DNPQ", "DNP", "WD", "EX", "DNA"]);
const disqualified = (v: string) => ["DQ", "DSQ"].includes(v);
function participation(r: RaceClassification) {
  return (
    !noStart.has(r.positionText) &&
    (!disqualified(r.positionText) ||
      (r.laps !== null && r.laps > 0) ||
      !!r.time)
  );
}
/** Drivers: same driver/race once, includes lawful shared drives. Teams: same
 * race/constructor/vehicle number once. Initial grid is evidence, not required.
 * DQ/DSQ alone does not prove participation; unresolved groups are distinct. */
export function stats(
  classifications: RaceClassification[],
  id: string,
  kind: "driverId" | "constructorId",
) {
  const groups = new Map<string, RaceClassification[]>();
  let unidentified = 0;
  for (const row of classifications) {
    if (row[kind] !== id) continue;
    if (!/^\d{4}\/[1-9]\d*$/.test(row.raceKey))
      throw Error("Missing race identity");
    if (kind === "constructorId" && !row.driverNumber) {
      unidentified++;
      continue;
    }
    const key = JSON.stringify([
      row.raceKey,
      kind === "driverId" ? row.driverId : row.constructorId,
      kind === "constructorId" ? row.driverNumber : null,
    ]);
    const g = groups.get(key) || [];
    g.push(row);
    groups.set(key, g);
  }
  const all = [...groups.values()],
    started = all.filter((g) => g.some(participation));
  return {
    entries: all.length,
    starts: started.length,
    wins: all.filter((g) => g.some((r) => r.positionText === "1")).length,
    podiums: all.filter((g) =>
      g.some((r) => ["1", "2", "3"].includes(r.positionText)),
    ).length,
    poles: all.filter((g) => g.some((r) => r.polePosition === true)).length,
    dsq: all.filter((g) => g.some((r) => disqualified(r.positionText))).length,
    unknownStarts: all.filter(
      (g) =>
        !g.some(participation) && g.some((r) => disqualified(r.positionText)),
    ).length,
    retirements: started.filter((g) =>
      g.some(
        (r) =>
          participation(r) &&
          !disqualified(r.positionText) &&
          (["DNF", "RET"].includes(r.positionText) || r.reasonRetired !== null),
      ),
    ).length,
    gridConfirmed: started.filter((g) =>
      g.some((r) => participation(r) && r.sharedCar === false && r.initialGrid),
    ).length,
    withShared: started.filter((g) =>
      g.some((r) => participation(r) && r.sharedCar === true),
    ).length,
    unidentified,
  };
}
export type Frame = {
  session: string;
  stamp: number;
  car: string;
  type: string;
  values: Record<string, string | number | boolean | null>;
};
/** Exchange has two scoped participants; it is not an interval and not a global event. */
export function exchangeCars(f: Frame): string[] {
  if (f.type !== "exchange") return [];
  const from = f.values.exchangeFrom,
    to = f.values.exchangeTo;
  return typeof from === "string" &&
    /^\d{1,3}$/.test(from) &&
    typeof to === "string" &&
    /^\d{1,3}$/.test(to) &&
    from !== to
    ? [from, to]
    : [];
}
export function controlScope(v: unknown): "Track" | "Sector" | "Driver" | null {
  return v === "Track" || v === "Sector" || v === "Driver" ? v : null;
}
export function controlScopeLabel(f: Frame) {
  const scope = controlScope(f.values.scope);
  const sourceCar = /^\d{1,3}$/.test(f.car) ? f.car : null;
  if (scope === "Driver")
    return sourceCar ? "车手 " + sourceCar : "车手范围 · 车号未知";
  if (scope === "Track" || scope === "Sector")
    return (
      (scope === "Track" ? "全赛道" : "分区") +
      (sourceCar ? " · 源车号 " + sourceCar : "")
    );
  return sourceCar ? "源车号 " + sourceCar + " · 范围未知" : "范围未知";
}
export function eventVisibleFor(f: Frame, car?: string) {
  if (f.type === "exchange") {
    const participants = exchangeCars(f);
    return participants.length === 2 && (!car || participants.includes(car));
  }
  if (f.type === "control" && car) {
    const scope = controlScope(f.values.scope);
    if (scope === "Driver") return /^\d{1,3}$/.test(f.car) && f.car === car;
    if (scope === "Track" || scope === "Sector") return true; // contextual, not a direct claim about the selected car
    // Unknown range remains explicitly unknown in the contextual event log;
    // an explicit source car is still scoped to that car.
  }
  return !car || !f.car || f.car === car;
}
export function atTime(
  frames: Frame[],
  session: string,
  clock: number,
  car?: string,
) {
  return frames
    .filter(
      (f) =>
        f.session === session && f.stamp <= clock && eventVisibleFor(f, car),
    )
    .sort((a, b) => a.stamp - b.stamp);
}
export function compareLines(
  a: { layout: string; d: number; v: number }[],
  b: typeof a,
  d: number,
) {
  if (!a.length || !b.length || a[0].layout !== b[0].layout) return null;
  function point(t: typeof a) {
    if (
      t.some(
        (v, i) =>
          !finite(v.v) ||
          !finite(v.d) ||
          v.layout !== t[0].layout ||
          (i > 0 && v.d <= t[i - 1].d),
      )
    )
      return null;
    let j = t.findIndex((v) => v.d >= d);
    if (j < 0 || d < t[0].d) return null;
    if (t[j].d === d) return t[j].v;
    if (!j) return null;
    return (
      t[j - 1].v +
      ((d - t[j - 1].d) / (t[j].d - t[j - 1].d)) * (t[j].v - t[j - 1].v)
    );
  }
  const x = point(a),
    y = point(b);
  return x === null || y === null ? null : x - y;
}
export function forecast(
  target: string,
  issued: string,
  hours: number,
  temp: number | null,
) {
  const h = (Date.parse(target) - Date.parse(issued)) / 3600000;
  return Number.isFinite(h) && h >= 0 && h <= hours && finite(temp)
    ? { airC: temp, trackC: null }
    : null;
}
export function activePenalties(
  records: {
    id: string;
    action: "issue" | "withdraw";
    published: string;
    expires: string;
    points: number;
  }[],
  at: string,
) {
  const t = Date.parse(at);
  const latest = new Map<string, (typeof records)[number]>();
  for (const r of [...records].sort(
    (a, b) => Date.parse(a.published) - Date.parse(b.published),
  ))
    if (Date.parse(r.published) <= t) latest.set(r.id, r);
  return [...latest.values()].filter(
    (r) => r.action === "issue" && t < Date.parse(r.expires),
  );
}
/** Replay navigation indexes completed lap observations for one selected
 * vehicle only. Conflicting receipts or non-monotonic/ambiguous anchors
 * are deliberately not selectable; timestamps never come from interpolation. */
export function lapAnchors(
  frames: Frame[],
  session: string,
  car: string,
  asOf: number,
) {
  if (!session || !car || !finite(asOf)) return [];
  const byLap = new Map<
    number,
    { stamps: Set<number>; seconds: Set<number> }
  >();
  for (const f of frames) {
    const lap = f.values.lap,
      sec = f.values.seconds;
    if (
      f.session !== session ||
      f.car !== car ||
      f.type !== "lap" ||
      !finite(f.stamp) ||
      f.stamp > asOf ||
      !finite(lap) ||
      !Number.isSafeInteger(lap) ||
      lap <= 0 ||
      !finite(sec) ||
      sec <= 0
    )
      continue;
    const group = byLap.get(lap) ?? {
      stamps: new Set<number>(),
      seconds: new Set<number>(),
    };
    group.stamps.add(f.stamp);
    group.seconds.add(sec);
    byLap.set(lap, group);
  }
  const candidates = [...byLap]
    .filter(([, g]) => g.stamps.size === 1 && g.seconds.size === 1)
    .map(([lap, g]) => ({ lap, stamp: [...g.stamps][0] }))
    .sort((a, b) => a.lap - b.lap);
  let maxBefore = -Infinity,
    minAfter = Infinity;
  const increasingBefore = candidates.map((r) => {
    const ok = r.stamp > maxBefore;
    maxBefore = Math.max(maxBefore, r.stamp);
    return ok;
  });
  const increasingAfter = [...candidates]
    .reverse()
    .map((r) => {
      const ok = r.stamp < minAfter;
      minAfter = Math.min(minAfter, r.stamp);
      return ok;
    })
    .reverse();
  return candidates.filter((_, i) => increasingBefore[i] && increasingAfter[i]);
}

/** Coverage is an independently verified transfer receipt, not inferred from
 * the presence of some pit rows or from a completed race. The adapter must
 * establish complete same-car history continuously from session start. */
export type PitCoverage = {
  session: string;
  car: string;
  fromSessionStart: true;
  start: number;
  through: number;
};
export function validPitCoverage(
  record: unknown,
  session: string,
  asOf: number,
): record is PitCoverage {
  if (!record || typeof record !== "object") return false;
  const c = record as Partial<PitCoverage>;
  return (
    c.session === session &&
    typeof c.car === "string" &&
    !!c.car.trim() &&
    c.car.length <= 20 &&
    c.fromSessionStart === true &&
    finite(c.start) &&
    finite(c.through) &&
    c.start <= c.through &&
    c.through <= asOf
  );
}
const isLapNumber = (v: unknown): v is number =>
  finite(v) && Number.isSafeInteger(v) && v > 0;

function observedLap(
  frames: Frame[],
  session: string,
  car: string,
  clock: number,
) {
  // A position may explicitly state a lap; a completed lap may also establish
  // the most recently observed lap. A partial lap row is not a completed lap.
  const records = frames.filter(
    (f) =>
      isLapNumber(f.values.lap) &&
      (f.type === "position" ||
        (f.type === "lap" && finite(f.values.seconds) && f.values.seconds > 0)),
  );
  if (!records.length) return null;
  const latest = records[records.length - 1].stamp;
  const atLatest = records.filter((f) => f.stamp === latest);
  const latestLaps = new Set(atLatest.map((f) => f.values.lap as number));
  if (latestLaps.size !== 1) return null;
  const lap = [...latestLaps][0];
  if (records.some((f) => (f.values.lap as number) > lap)) return null;
  if (
    atLatest.some((f) => f.type === "lap") &&
    !lapAnchors(frames, session, car, clock).some(
      (r) => r.lap === lap && r.stamp === latest,
    )
  )
    return null;
  return lap;
}

function tyreAt(frames: Frame[], lap: number | null) {
  if (lap === null) return null;
  const unique = new Map<
    string,
    {
      startLap: number;
      endLap: number;
      compound: string | null;
      ageAtStart: number | null;
    }
  >();
  for (const f of frames) {
    if (f.type !== "stint") continue;
    const r = f.values;
    // Missing endpoints cannot establish coverage or rule out overlap.
    // A single known bound can prove that the row is outside this lap.
    if (!isLapNumber(r.startLap) || !isLapNumber(r.endLap)) {
      if (
        (isLapNumber(r.startLap) && r.startLap > lap) ||
        (isLapNumber(r.endLap) && r.endLap < lap)
      )
        continue;
      return null;
    }
    if (r.startLap > r.endLap) return null;
    const x = {
      startLap: r.startLap,
      endLap: r.endLap,
      compound:
        typeof r.compound === "string" && r.compound.trim() ? r.compound : null,
      ageAtStart:
        finite(r.ageAtStart) &&
        Number.isSafeInteger(r.ageAtStart) &&
        r.ageAtStart >= 0
          ? r.ageAtStart
          : null,
    };
    // Exact retransmission does not create a second stint. Incompatible or
    // ambiguous overlapping ranges still fail the existing effectiveStint gate.
    unique.set(JSON.stringify([f.stamp, x]), x);
  }
  const effective = effectiveStint([...unique.values()], lap);
  return effective &&
    effective.age !== null &&
    !Number.isSafeInteger(effective.age)
    ? { ...effective, age: null }
    : effective;
}

function pitsAt(
  frames: Frame[],
  session: string,
  car: string,
  clock: number,
  coverage: PitCoverage[],
) {
  const byLap = new Map<number, number>(),
    byStamp = new Map<number, number>();
  let ambiguous = false;
  const pits = frames.filter((f) => f.type === "pit");
  for (const f of pits) {
    const lap = f.values.lap;
    if (
      !isLapNumber(lap) ||
      !finite(f.stamp) ||
      (byLap.has(lap) && byLap.get(lap) !== f.stamp) ||
      (byStamp.has(f.stamp) && byStamp.get(f.stamp) !== lap)
    ) {
      ambiguous = true;
      continue;
    }
    // The source event is identified by car/session/lap/time. Same-lap
    // different timestamps without a stable event identity are ambiguous, not
    // guessed to be either one stop or two.
    byLap.set(lap, f.stamp);
    byStamp.set(f.stamp, lap);
  }
  const matching = coverage.filter(
    (c) => validPitCoverage(c, session, Infinity) && c.car === car,
  );
  const starts = new Set(matching.map((c) => c.start));
  const complete =
    !ambiguous &&
    starts.size === 1 &&
    matching.some(
      (c) =>
        c.start <= clock &&
        clock <= c.through &&
        pits.every((f) => f.stamp >= c.start),
    );
  return {
    observedPitCount: ambiguous ? null : byLap.size,
    pitCount: complete ? byLap.size : null,
  };
}

export type TowerState = {
  car: string;
  place: string | number | null;
  ahead: string | number | null;
  leader: string | number | null;
  lap: number | null;
  lastLap: number | null;
  lastLapNumber: number | null;
  compound: string | null;
  stintStart: number | null;
  stintEnd: number | null;
  pitLap: number | null;
  laneSec: number | null;
  stationarySec: number | null;
  tyreCompound: string | null;
  tyreAge: number | null;
  observedPitCount: number | null;
  pitCount: number | null;
};
/** Reconstruct last observed fields at selected time. A null in the newest record remains
 * unknown and is not replaced by an earlier value. Unrelated telemetry never erases a type. */
export function towerAt(
  frames: Frame[],
  session: string,
  clock: number,
  pitCoverage: PitCoverage[] = [],
): TowerState[] {
  const cars = new Map<string, TowerState>();
  const carEvidence = new Map<string, Frame[]>();
  const n = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const gap = (v: unknown) =>
    typeof v === "string" || typeof v === "number" ? v : null;
  for (const f of atTime(frames, session, clock)) {
    if (!f.car) continue;
    if (["position", "lap", "stint", "pit"].includes(f.type)) {
      const evidence = carEvidence.get(f.car) ?? [];
      evidence.push(f);
      carEvidence.set(f.car, evidence);
    }
    let row = cars.get(f.car);
    if (!row) {
      row = {
        car: f.car,
        place: null,
        ahead: null,
        leader: null,
        lap: null,
        lastLap: null,
        lastLapNumber: null,
        compound: null,
        stintStart: null,
        stintEnd: null,
        pitLap: null,
        laneSec: null,
        stationarySec: null,
        tyreCompound: null,
        tyreAge: null,
        observedPitCount: null,
        pitCount: null,
      };
      cars.set(f.car, row);
    }
    const r = f.values;
    if (f.type === "position") {
      row.place = gap(r.place);
      if (n(r.lap) !== null) row.lap = n(r.lap);
    }
    if (f.type === "intervals") {
      row.ahead = gap(r.ahead);
      row.leader = gap(r.leader);
    }
    if (f.type === "lap") {
      row.lastLap = n(r.seconds);
      row.lastLapNumber = n(r.lap);
    }
    if (f.type === "stint") {
      row.compound = typeof r.compound === "string" ? r.compound : null;
      row.stintStart = n(r.startLap);
      row.stintEnd = n(r.endLap);
    }
    if (f.type === "pit") {
      row.pitLap = n(r.lap);
      row.laneSec = n(r.laneSec);
      row.stationarySec = n(r.stationarySec);
    }
  }
  for (const row of cars.values()) {
    const evidence = carEvidence.get(row.car) ?? [];
    row.lap = observedLap(evidence, session, row.car, clock);
    const tyre = tyreAt(evidence, row.lap);
    row.tyreCompound = tyre?.compound ?? null;
    row.tyreAge = tyre?.age ?? null;
    Object.assign(row, pitsAt(evidence, session, row.car, clock, pitCoverage));
  }
  return [...cars.values()].sort(
    (a, b) =>
      (n(a.place) ?? Infinity) - (n(b.place) ?? Infinity) ||
      a.car.localeCompare(b.car),
  );
}
