import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  latest,
  lastHistoricalSeason,
  rows,
  display,
  sessionNames,
  raceClassifications,
  type Season,
  type SessionBook,
} from "./data";
import { paceSamples, publishedFeed } from "./feed";
import { standingChoices, comparisonRows } from "./standingIdentity";
import { PaceNotebook } from "./PaceNotebook";
import { FastestLaps } from "./HistoricalStory";
import { GridFinishPanel } from "./GridFinishPanel";
import { project, strategic, stats, verdict } from "./analysis";
import {
  Frame,
  Hero,
  Table,
  Source,
  Load,
  useQuery,
  useFacts,
  href,
  raceName,
  SeasonPick,
} from "./view";
const tools = {
  compare: "同季比较",
  pace: "圈速实验室",
  strategy: "换胎策略",
  championship: "冠军算分",
};
function Num({
  name,
  value,
  set,
  min = 0,
}: {
  name: string;
  value: string;
  set: (v: string) => void;
  min?: number;
}) {
  return (
    <label>
      {name}{" "}
      <input
        type="number"
        step="any"
        min={min}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
const n = (x: string) => (x.trim() === "" ? NaN : Number(x));
export function Lab() {
  const { p, patch, year } = useQuery(lastHistoricalSeason);
  const tool = p.get("tool") || "compare";
  const season = year;
  const data = useFacts<Season>(season ? season + ".json" : null),
    book = useFacts<SessionBook>(
      season && ["compare", "pace"].includes(tool)
        ? season + "-sessions.json"
        : null,
    );
  const [laps, setLaps] = useState("56"),
    [stop, setStop] = useState("19"),
    [alt, setAlt] = useState("25"),
    [early, setEarly] = useState("93"),
    [late, setLate] = useState("92"),
    [loss, setLoss] = useState("22"),
    [fA, fa] = useState("1"),
    [fB, fb] = useState("2"),
    [pa, sa] = useState("0"),
    [pb, sb] = useState("0"),
    [event, se] = useState("RACE"),
    [distance, sd] = useState("full");
  const rounds = data.snap?.payload?.races || [];
  const round =
    p.get("round") ??
    String(
      rounds.filter((x) => x.classified).at(-1)?.round ||
        rounds[0]?.round ||
        "",
    );
  const selectedRace = rounds.find((r) => String(r.round) === round);
  const selectedSession = p.get("session") ?? "RACE";
  const sessionValid =
    selectedRace?.sessions.some((s) => s[0] === selectedSession) === true;
  const paceKey = [season, round, selectedSession].join("/");
  const paceModel = paceSamples(
    sessionValid ? publishedFeed(paceKey) : null,
    paceKey,
  );
  const kind = p.get("group") === "teams" ? "constructorId" : "driverId";
  const list = rows(
    data.snap?.payload?.[kind === "driverId" ? "ds" : "ts"],
    kind === "driverId" ? "ds" : "ts",
  );
  const vals = book.snap?.payload ? raceClassifications(book.snap.payload) : [];
  const choices = standingChoices(
    list,
    kind === "driverId" ? "ds" : "ts",
    vals,
  );
  const ids = choices.map((x) => x.id);
  const a = p.get("a") || ids[0],
    b = p.get("b") || ids[1];
  const one = strategic(n(laps), n(stop), n(early), n(late), n(loss)),
    two = strategic(n(laps), n(alt), n(early), n(late), n(loss));
  const A = project(season || 0, event, n(fA), distance),
    B = project(season || 0, event, n(fB), distance);
  return (
    <Frame>
      <Hero eyebrow="ANALYSIS LAB / 场外实验室" title="分析工具">
        官方分类、按数据计算及个人情景假设分别展示。
      </Hero>
      <nav className="sp-tabs" aria-label="分析工具">
        {Object.entries(tools).map(([k, v]) => (
          <button
            className={tool === k ? "active" : ""}
            onClick={() => patch({ tool: k })}
            key={k}
          >
            {v}
          </button>
        ))}
      </nav>
      <SeasonPick
        year={year}
        set={(v) => patch({ season: v, a: null, b: null, round: null })}
      />
      {!season ? (
        <p>无此赛季。</p>
      ) : tool === "compare" ? (
        <section id="obs18">
          <h2>同赛季比较</h2>
          <label>
            类别{" "}
            <select
              value={kind}
              onChange={(e) =>
                patch({
                  group: e.target.value === "driverId" ? "drivers" : "teams",
                  a: null,
                  b: null,
                })
              }
            >
              <option value="driverId">车手</option>
              <option value="constructorId">车队</option>
            </select>
          </label>
          {!data.snap?.payload ? (
            <Load state={data} />
          ) : !book.snap?.payload ? (
            <Load state={book} />
          ) : !ids.length ? (
            <p>
              此赛季暂无已发布成绩。发车对完赛尚未公布。
              <Link
                to={"/analysis?tool=compare&season=" + lastHistoricalSeason}
              >
                查看 {lastHistoricalSeason} 比较
              </Link>
            </p>
          ) : (
            <>
              <div className="sp-row">
                {[
                  ["a", a],
                  ["b", b],
                ].map(([k, v]) => (
                  <label key={k}>
                    对象 {k.toUpperCase()}{" "}
                    <select
                      value={v || ""}
                      onChange={(e) => patch({ [k]: e.target.value })}
                    >
                      {!ids.includes(v) && (
                        <option value="">选择精确身份</option>
                      )}
                      {choices.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              {!book.snap?.payload ? (
                <Load state={book} />
              ) : a === b || ![a, b].every((id) => ids.includes(id)) ? (
                <p>请选择两个不同的有效对象。</p>
              ) : (
                <Table
                  caption={
                    kind === "driverId"
                      ? "正赛：每名车手每分站一次，包括共享驾驶"
                      : "正赛：每分站同一构造商车号一次，不因换车手增加车次"
                  }
                  heads={[
                    "对象",
                    "积分榜积分",
                    kind === "driverId" ? "参赛 / 发车" : "参赛赛车",
                    "胜场",
                    "杆位",
                    "领奖台",
                    "退赛",
                    "DSQ",
                    "除名且发车未知",
                    "初始格有证据",
                    "含共享记录",
                  ]}
                  records={[a, b].map((id) => {
                    const choice = choices.find((x) => x.id === id)!;
                    const candidates = comparisonRows(choice, vals);
                    const v = candidates
                      ? stats(candidates, choice.entity, kind)
                      : null;
                    return [
                      choice.label,
                      choice.aggregate ? "无单一积分身份" : choice.row?.points,
                      v?.starts,
                      v?.wins,
                      v?.poles,
                      v?.podiums,
                      v?.retirements,
                      v?.dsq,
                      v?.unknownStarts,
                      v?.gridConfirmed,
                      v?.withShared,
                    ];
                  })}
                />
              )}
              {a !== b &&
                [a, b].every((id) => ids.includes(id)) &&
                book.snap?.payload &&
                data.snap?.payload && (
                  <GridFinishPanel
                    key={[season, kind, a, b].join("/")}
                    season={data.snap.payload}
                    book={book.snap.payload}
                    requestedRound={p.get("round")}
                    onRoundChange={(v) => patch({ round: v })}
                    choices={[
                      choices.find((x) => x.id === a)!,
                      choices.find((x) => x.id === b)!,
                    ]}
                  />
                )}
              <p>
                车手每站实际参赛一次，包括换车或接驾，即使没有本人初始格。同场驾驶多辆车不重复计。车队按同一分站、构造商及车号统计赛车，不按驾驶人数计。退赛为该单位至少一次实际退车（含已分类但明确退赛），不计未发车及DQ/DSQ。胜场、领奖台、杆位也按统计单位去重，正式分类及积分不变。初始格有证据指非共享附加行与原发车格匹配；无初始格不等于没参赛。除名无完成圈或历时证据、也无该单位其他参赛记录者单列发车未知，故参赛数可能少于来源含全部除名的发车计数。
              </p>
              {[a, b].some(
                (id) => choices.find((x) => x.id === id)?.ambiguous,
              ) && <p>此身份无法唯一追踪；保留最终积分，不推断对应车次。</p>}
              {kind === "constructorId" && (
                <p>
                  有多个积分实体时可选构造商汇总（不绑定单条或加总官方积分），也可选明确的构造商/动力组合；若组合仍不唯一，拒绝归属车次。
                </p>
              )}
            </>
          )}
        </section>
      ) : tool === "pace" ? (
        <section id="obs20">
          <h2>历史圈速分析</h2>

          {!data.snap?.payload ? (
            <Load state={data} />
          ) : (
            <>
              <label>
                分站{" "}
                <select
                  aria-label="分站"
                  value={selectedRace ? round : ""}
                  onChange={(e) => patch({ round: e.target.value })}
                >
                  {!selectedRace && <option value="">无此分站</option>}
                  {rounds.map((r) => (
                    <option key={r.round} value={r.round}>
                      R{r.round} · {raceName(r)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                会话{" "}
                <select
                  aria-label="会话"
                  disabled={!selectedRace}
                  value={sessionValid ? selectedSession : ""}
                  onChange={(e) => patch({ session: e.target.value })}
                >
                  {!sessionValid && <option value="">无此会话</option>}
                  {selectedRace?.sessions.map(([key]) => (
                    <option key={key} value={key}>
                      {sessionNames[key]}
                    </option>
                  ))}
                </select>
              </label>
              {sessionValid && selectedRace ? (
                <>
                  <p>
                    分析范围：{season} R{round} · {raceName(selectedRace)} ·{" "}
                    {sessionNames[selectedSession]}
                  </p>
                  <Link
                    to={href(
                      season,
                      selectedRace.round,
                      "recap",
                      selectedSession,
                    )}
                  >
                    返回同场复盘 →
                  </Link>
                  {book.snap?.payload?.detail[round] ? (
                    <FastestLaps
                      detail={book.snap.payload.detail[round]}
                      session={selectedSession}
                      courseLength={selectedRace.courseLength}
                    />
                  ) : (
                    <Load state={book} />
                  )}
                  {paceModel.laps.length ? (
                    <PaceNotebook
                      key={paceKey}
                      {...paceModel}
                      session={paceKey}
                    />
                  ) : (
                    <p>
                      干净圈速与胎衰：可比样本
                      0。无获权的逐圈胎龄、交通、旗语数据，不能把最快圈或平均速度当干净圈中位数。
                      <Link to={"/data-sources?season=" + season + "#obs20"}>
                        来源与覆盖 →
                      </Link>
                    </p>
                  )}
                </>
              ) : (
                <p role="status">
                  此分站无所选会话；无对应数据，不使用其他会话填补。请选择有效分站和会话。
                </p>
              )}
            </>
          )}
        </section>
      ) : tool === "strategy" ? (
        <section id="obs21">
          <h2>改变进站圈，比较总耗时</h2>
          <p>假设一次停站、同一赛车、两种恒定圈速，单位为秒。不是赛事预测。</p>
          <div className="sp-inputs">
            {[
              [laps, setLaps, "总圈数"],
              [stop, setStop, "方案 A 进站圈"],
              [alt, setAlt, "方案 B 进站圈"],
              [early, setEarly, "首段圈速（秒）"],
              [late, setLate, "后段圈速（秒）"],
              [loss, setLoss, "进站损失（秒）"],
            ].map(([v, s, l]) => (
              <Num
                key={String(l)}
                name={String(l)}
                value={String(v)}
                set={s as any}
              />
            ))}
          </div>
          <p role="status">
            {one === null || two === null
              ? "请输入有效圈数与时间；进站必须在完赛前。"
              : "A：" +
                one.toFixed(2) +
                " 秒；B：" +
                two.toFixed(2) +
                " 秒。B 相对于 A " +
                (two - one).toFixed(2) +
                " 秒。"}
          </p>
        </section>
      ) : tool === "championship" ? (
        <section id="obs21">
          <h2>单场积分推演</h2>
          <p>
            支持已核的 2025–2027
            年正赛与冲刺的分段积分；除“不足两圈”外，假设已满足无安全车连续两圈条件；无最快圈奖励。不宣称正式冠军归属。
            <a href="https://www.fia.com/system/files/documents/fia_2027_f1_regulations_-_section_a_general_provisions_-_iss_01_-_2026-12-10.pdf">
              2027 FIA A2.2 规则来源
            </a>
          </p>
          <div className="sp-inputs">
            <label>
              赛制{" "}
              <select value={event} onChange={(e) => se(e.target.value)}>
                <option value="RACE">正赛</option>
                <option value="SPRINT">冲刺</option>
              </select>
            </label>
            <label>
              距离{" "}
              <select value={distance} onChange={(e) => sd(e.target.value)}>
                <option value="full">至少 75%</option>
                <option value="lt75">50% 至不足 75%</option>
                <option value="lt50">25% 至不足 50%</option>
                <option value="lt25">至少两圈，不足 25%</option>
                <option value="noGreen">不足两圈有效绿旗圈</option>
              </select>
            </label>
            {[
              [pa, sa, "A 当前积分"],
              [pb, sb, "B 当前积分"],
              [fA, fa, "A 假设名次"],
              [fB, fb, "B 假设名次"],
            ].map(([v, s, l]) => (
              <Num
                key={String(l)}
                name={String(l)}
                value={String(v)}
                set={s as any}
              />
            ))}
          </div>
          <p role="status">
            {A === null || B === null
              ? "该年份、赛制或名次不在已核规则范围，不计算。"
              : Number(fA) === Number(fB) ||
                  ![n(pa), n(pb)].every((v) => Number.isFinite(v) && v >= 0)
                ? "两车不能占同一名次，积分须有效且非负。"
                : "A " +
                  (n(pa) + A) +
                  " 分；B " +
                  (n(pb) + B) +
                  " 分。" +
                  verdict(n(pa) + A, n(pb) + B)}
          </p>
        </section>
      ) : (
        <p>无此分析工具。</p>
      )}
      {year && <Source y={year} />}
    </Frame>
  );
}
