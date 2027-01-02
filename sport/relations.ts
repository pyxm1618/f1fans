import { rows, sessionNames, type Season, type SessionBook } from "./data";
export type Relation = {
  driver: string;
  team: string;
  round: number;
  nominated: boolean;
  test: boolean;
  records: {
    session: string;
    status: string;
    shared: boolean;
    witnessed: boolean;
  }[];
};
export function relations(s: Season, book: SessionBook): Relation[] {
  const by = new Map<string, Relation>();
  function get(driver: string, team: string, round: number) {
    const key = JSON.stringify([driver, team, round]);
    let r = by.get(key);
    if (!r) {
      r = { driver, team, round, nominated: false, test: false, records: [] };
      by.set(key, r);
    }
    return r;
  }
  for (const [driver, team, rounds, test] of s.roster)
    for (const round of rounds) {
      if (!s.races.some((r) => r.round === round)) continue;
      const r = get(driver, team, round);
      r.nominated = true;
      r.test ||= test === true;
    }
  for (const [round, d] of Object.entries(book.detail))
    for (const [session, list] of Object.entries(d.results))
      for (const row of rows(list, "sessions")) {
        if (
          typeof row.driverId !== "string" ||
          typeof row.constructorId !== "string"
        )
          continue;
        get(row.driverId, row.constructorId, Number(round)).records.push({
          session,
          status:
            typeof row.positionText === "string"
              ? row.positionText
              : "状态未收录",
          shared: row.sharedCar === true,
          witnessed:
            (typeof row.laps === "number" && row.laps > 0) || !!row.time,
        });
      }
  return [...by.values()];
}
const noStart = ["DNS", "DNQ", "DNPQ", "DNP", "WD", "EX", "DNA"];
export function relationLabel(rel: Relation) {
  const race = rel.records.filter((r) => r.session === "RACE");
  const facts = race.length
    ? race.map(
        (r) =>
          r.status +
          " · " +
          (noStart.includes(r.status)
            ? "未发车/未获资格"
            : ["DSQ", "DQ"].includes(r.status)
              ? r.witnessed
                ? "有参赛证据，取消资格"
                : "取消资格，是否发车未确认"
              : r.shared
                ? "有共享驾驶记录"
                : "正式分类（非单凭名册判定发车）"),
      )
    : [
        ...new Set(
          rel.records.map((r) => sessionNames[r.session] || r.session),
        ),
      ].map((x) => x + " 分类（非正赛发车证据）");
  return facts.length
    ? facts.join("；") + (rel.test ? "；赛季名单曾标测试车手" : "")
    : rel.nominated
      ? rel.test
        ? "测试车手名单（未有当站分类）"
        : "报名/赛季名单（未有当站分类）"
      : "未有证据";
}
