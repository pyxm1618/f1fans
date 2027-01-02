import React, { useState } from "react";
import { Link } from "react-router-dom";
import { display, type Season, type SessionBook } from "./data";
import type { Standing } from "./standingIdentity";
import { gridFinishRows } from "./gridFinish";
import { Table, href, raceName } from "./view";

export function GridFinishPanel({
  season,
  book,
  choices,
  requestedRound,
  onRoundChange,
}: {
  season: Season;
  book: SessionBook;
  choices: [Standing, Standing];
  requestedRound: string | null;
  onRoundChange: (round: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const last = season.races.filter((r) => r.classified).at(-1)?.round;
  // URL is the round authority, including browser back/forward and object changes.
  // An explicit missing round must not fall back to the latest race.
  const round = requestedRound ?? (last ? String(last) : "all");
  const race = season.races.find((r) => String(r.round) === round);
  const invalidRound = round !== "all" && !race;
  const selected = choices.flatMap((choice, i) =>
    gridFinishRows(season, book, choice).map((r) => ({
      ...r,
      side: i === 0 ? "A" : "B",
      object: choice.label,
    })),
  );
  const shown = selected.filter(
    (r) => round === "all" || String(r.round) === round,
  );
  return (
    <section aria-label="逐站发车对完赛">
      <h3>发车对完赛 · 逐站明细</h3>
      <p>
        正赛同车手、同构造商及同车号的初始格与正式分类，按同一 F1DB
        历史版本查看；不是过线顺序或超车次数。
      </p>
      <p>
        对照范围：{season.year} ·{" "}
        {round === "all"
          ? "全部已收录分站"
          : race
            ? `R${race.round} · ${raceName(race)}`
            : "无此分站"}
      </p>
      <button aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? "收起逐站发车对完赛" : "查看逐站发车对完赛"}
      </button>
      {open && (
        <>
          <label>
            对照分站{" "}
            <select
              aria-label="对照分站"
              value={round}
              onChange={(e) => onRoundChange(e.target.value)}
            >
              {invalidRound && <option value={round}>无此分站</option>}
              <option value="all">全部已收录分站</option>
              {season.races.map((r) => (
                <option key={r.round} value={String(r.round)}>
                  R{r.round} · {raceName(r)}
                </option>
              ))}
            </select>
          </label>
          <p>
            升降 = 初始格 −
            正式完赛名次；仅在初始格与分类记载发车位一致、身份唯一且无退赛/共享等歧义时计算。PL（维修区）、DNS、DNF、DSQ、缺记录等均不填造数值。
          </p>
          {choices.some((c) => c.ambiguous) && (
            <p>所选身份存在歧义的一方不推断对应发车及完赛记录。</p>
          )}
          {choices.map(
            (choice, i) =>
              !shown.some((r) => r.side === (i === 0 ? "A" : "B")) && (
                <p key={i}>
                  {i === 0 ? "A" : "B"} · {choice.label}
                  ：本范围无可唯一绑定的正式分类，不推断发车或完赛。
                </p>
              ),
          )}
          {!shown.length ? (
            <p role="status">
              所选分站或对象尚无可核的正赛正式分类，不推断发车或完赛。
            </p>
          ) : (
            <Table
              caption="同源初始格、分类记载发车位及正式结果（非过线）"
              heads={[
                "分站",
                "对象",
                "车手 / 构造商 / 车号",
                "初始发车格",
                "分类记载发车位",
                "正式完赛分类",
                "名次升降",
                "依据与限制",
              ]}
              records={shown.map((r) => {
                const race = season.races.find((x) => x.round === r.round)!;
                return [
                  <Link to={href(season.year, r.round, "recap", "RACE")}>
                    R{r.round} · {raceName(race)}
                  </Link>,
                  r.side + " · " + r.object,
                  [
                    display(r.driver),
                    display(r.constructor, null, "constructors"),
                    r.car ?? "车号未知",
                  ].join(" / "),
                  r.grid ?? "未知",
                  r.recordedStart ?? "未知",
                  r.final ?? "未知",
                  r.gain === null
                    ? "不计算"
                    : r.gain > 0
                      ? "+" + r.gain
                      : String(r.gain),
                  r.note,
                ];
              })}
            />
          )}
        </>
      )}
    </section>
  );
}
