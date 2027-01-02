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
    out.push(...sessionGridFinishRows(detail, "RACE", race.round, choice));
  }
  return sorted(out);
}

export function sessionGridFinishRows(
  detail: import("./data").Detail,
  session: string,
  round: number,
  choice?: Standing,
): GridFinishRow[] {
  if (!["RACE", "SPRINT"].includes(session) || choice?.ambiguous) return [];
  const out: GridFinishRow[] = [];
  const all = rows(detail.results[session], "sessions"),
    grids = rows(session === "RACE" ? detail.grid : detail.sprintGrid, "grid");
  for (const r of all) {
    const driver = text(r.driverId),
      constructor = text(r.constructorId),
      car = text(r.driverNumber);
    if (
      choice &&
      (choice.kind === "ds"
        ? driver !== choice.entity
        : constructor !== choice.entity ||
          (!choice.aggregate && text(r.engineManufacturerId) !== choice.engine))
    )
      continue;
    const validId = !!driver && !!constructor && !!car;
    const same = validId ? all.filter((x) => identity(x) === identity(r)) : [];
    const carRows = validId ? all.filter((x) => vehicle(x) === vehicle(r)) : [];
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
      round,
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
  return sorted(out);
}
function sorted(out: GridFinishRow[]) {
  return out.sort(
    (a, b) =>
      a.round - b.round ||
      String(a.driver).localeCompare(String(b.driver)) ||
      String(a.car).localeCompare(String(b.car)),
  );
}

/** Presentation evidence from the same classification identity, with the
 * original starting-grid entry and final classification's recorded actual
 * start kept independent. A shared-drive row does not prove the person drove
 * at the start. Never use a teammate's initial grid or synthesize missing data.
 */
export function startPositionEvidence(
  detail: import("./data").Detail,
  session: string,
  r: Fact,
) {
  if (!["RACE", "SPRINT"].includes(session))
    return {
      initial: null,
      recorded: null,
      shared: false,
      ambiguous: true,
      startLabel: "分类记载发车位（身份需核）",
    };
  const list = rows(detail.results[session], "sessions"),
    grid = rows(session === "RACE" ? detail.grid : detail.sprintGrid, "grid");
  const valid =
    !!text(r.driverId) && !!text(r.constructorId) && !!text(r.driverNumber);
  const same = valid ? list.filter((x) => identity(x) === identity(r)) : [];
  const sameVehicle = valid
    ? list.filter((x) => vehicle(x) === vehicle(r))
    : [];
  const matches = valid ? grid.filter((x) => identity(x) === identity(r)) : [];
  const shared =
    r.sharedCar === true ||
    sameVehicle.some((x) => x.sharedCar === true || x.driverId !== r.driverId);
  const ambiguous =
    !valid || same.length !== 1 || matches.length > 1 || r.sharedCar !== false;
  const unable = noStart.has(String(r.positionText));
  const uncertainDq =
    dsq.has(String(r.positionText)) &&
    !(typeof r.laps === "number" && r.laps > 0) &&
    !r.time;
  const startLabel = shared
    ? "分类赛车发车位（共享驾驶）"
    : unable
      ? "分类记载发车位（未发车）"
      : uncertainDq
        ? "分类记载发车位（发车未确认）"
        : ambiguous
          ? "分类记载发车位（身份需核）"
          : "实际发车（分类记载）";
  return {
    initial:
      same.length === 1 && matches.length === 1
        ? text(matches[0].positionText)
        : null,
    recorded: same.length === 1 ? text(same[0].gridPositionText) : null,
    shared,
    ambiguous,
    startLabel,
  };
}
export function displayStartPosition(value: string | null, prefix = true) {
  if (!value) return "未收录";
  if (value === "PL") return "维修区发车";
  return prefix && rank(value) !== null ? "P" + value : value;
}
