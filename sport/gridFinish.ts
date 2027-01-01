import { rows, type Season, type SessionBook } from "./data";
import type { Standing } from "./standingIdentity";

type Fact = ReturnType<typeof rows>[number];
export type GridFinishRow = {
  round: number;
  driver: string | null;
  constructor: string | null;
  car: string | null;
  grid: string | null;
  recordedStart: string | null;
  final: string | null;
  gain: number | null;
  note: string;
};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const rank = (v: string | null) =>
  v !== null && /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v))
    ? Number(v)
    : null;
const vehicle = (r: Fact) => JSON.stringify([r.constructorId, r.driverNumber]);
const identity = (r: Fact) =>
  JSON.stringify([r.driverId, r.constructorId, r.driverNumber]);
const noStart = new Set(["DNS", "DNQ", "DNPQ", "DNP", "WD", "EX", "DNA"]);
const dsq = new Set(["DQ", "DSQ"]);

/** Exact same-release, same-season, same-round RACE classification and official
 * initial grid, matched on driver, constructor and actual vehicle number.
 * Do not replace an initial-grid row with qualifying or another driver's car.
 * Final rank is the published classification, not the order at the line. */
export function gridFinishRows(
  season: Season,
  book: SessionBook,
  choice: Standing,
): GridFinishRow[] {
  if (
    season.year !== book.year ||
    season.release !== book.release ||
    choice.ambiguous
  )
    return [];
  const out: GridFinishRow[] = [];
  for (const race of season.races) {
    if (!race.classified || !race.sessions.some((s) => s[0] === "RACE"))
      continue;
    const detail = book.detail[String(race.round)];
    if (!detail) continue;
    const all = rows(detail.results.RACE, "sessions"),
      grids = rows(detail.grid, "grid");
    for (const r of all) {
      const driver = text(r.driverId),
        constructor = text(r.constructorId),
        car = text(r.driverNumber);
      if (
        choice.kind === "ds"
          ? driver !== choice.entity
          : constructor !== choice.entity ||
            (!choice.aggregate &&
              text(r.engineManufacturerId) !== choice.engine)
      )
        continue;
      const validId = !!driver && !!constructor && !!car;
      const same = validId
        ? all.filter((x) => identity(x) === identity(r))
        : [];
      const carRows = validId
        ? all.filter((x) => vehicle(x) === vehicle(r))
        : [];
      const driverRows = driver ? all.filter((x) => x.driverId === driver) : [];
      const matches = validId
        ? grids.filter((x) => identity(x) === identity(r))
        : [];
      const grid = matches.length === 1 ? text(matches[0].positionText) : null;
      const recordedStart = text(r.gridPositionText),
        final = text(r.positionText);
      const g = rank(grid),
        st = rank(recordedStart),
        f = rank(final);
      const shared =
        r.sharedCar === true ||
        carRows.some((x) => x.sharedCar === true || x.driverId !== driver);
      const ambiguous =
        !validId ||
        same.length !== 1 ||
        driverRows.length !== 1 ||
        carRows.length !== 1 ||
        r.sharedCar !== false;
      const retired =
        !!text(r.reasonRetired) || final === "DNF" || final === "RET";
      const note: string[] = [];
      if (final && noStart.has(final)) note.push("未发车 / 未获资格");
      else if (final && dsq.has(final)) note.push("取消资格");
      else if (retired)
        note.push(f !== null ? "有正式名次，另有退赛记录" : "退赛");
      else if (f === null) note.push("未分类或完赛名次未知");
      else note.push("已发布正式分类");
      if (shared) note.push("共享驾驶；不计算个人名次升降");
      else if (ambiguous) note.push("车手 / 赛车身份或分类记录不唯一");
      if (matches.length !== 1 || !grid)
        note.push(matches.length > 1 ? "初始格记录不唯一" : "初始格未知");
      if (grid === "PL" || recordedStart === "PL") note.push("维修区发车记录");
      else if (recordedStart === null) note.push("分类发车位未知");
      else if (grid !== null && grid !== recordedStart)
        note.push("初始格与分类发车位不同");
      const uniqueSlot =
        g !== null &&
        grids.filter((x) => rank(text(x.positionText)) === g).length === 1;
      if (g !== null && !uniqueSlot) note.push("初始格名次不唯一");
      // A numeric difference is a rank comparison, not a count of overtakes.
      // Numeric classifications explicitly marked retired are not finishers.
      const gain =
        !shared &&
        !ambiguous &&
        !retired &&
        uniqueSlot &&
        g !== null &&
        st === g &&
        f !== null
          ? g - f
          : null;
      out.push({
        round: race.round,
        driver,
        constructor,
        car,
        grid,
        recordedStart,
        final,
        gain,
        note: note.join("；"),
      });
    }
  }
  return out.sort(
    (a, b) =>
      a.round - b.round ||
      String(a.driver).localeCompare(String(b.driver)) ||
      String(a.car).localeCompare(String(b.car)),
  );
}
