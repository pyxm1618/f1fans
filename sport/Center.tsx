import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  bj,
  winnerLabel,
  season,
  latest,
  display,
  rows,
  sessionNames,
  ics,
  type Race,
  type Season,
  type SessionBook,
  type Detail,
} from "./data";
import { bjDate, plannedNext, countdown, sessionTimestamp } from "./calendar";
import { publishedFeed } from "./feed";
import { Instrument } from "./Instrument";
import { features, documents, cnDecision } from "./features";
import {
  useQuery,
  useFacts,
  Source,
  Hero,
  Table,
  SeasonPick,
  Load,
  raceName,
  href,
  Frame,
} from "./view";
const phases = {
  overview: "赛前",
  timing: "计时台",
  recap: "复盘",
  technical: "技术",
};
export function Calendar({ r, y, kind }: { r: Race; y: number; kind: string }) {
  const v = ics(r, y, kind);
  return v ? (
    <a
      download={y + "-" + r.round + "-" + kind + ".ics"}
      href={"data:text/calendar;charset=utf-8," + encodeURIComponent(v)}
    >
      存入日历
    </a>
  ) : null;
}
export function Center({ schedule = false }: { schedule?: boolean }) {
  const { p, patch, year } = useQuery();
  const state = useFacts<Season>(year ? year + ".json" : null);
  const sea = state.snap?.payload;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const timer = setInterval(sync, 1000);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);
  const races = sea?.races ?? [];
  const upcoming = plannedNext(races, now);
  const next = upcoming?.race;
  const last = races.filter((r) => r.classified).at(-1);
  const recentData = useFacts<Season>(
    year === latest && !schedule ? latest - 1 + ".json" : null,
  );
  const recent = recentData.snap?.payload?.races
    .filter((r) => r.classified)
    .at(-1);
  const todayUtc = new Date(now).toISOString();
  const today = bjDate(todayUtc.slice(0, 10), todayUtc.slice(11, 16))!;
  const dateOnly = races
    .filter((r) => !r.classified)
    .flatMap((r) =>
      r.sessions
        .filter((s) => s[1] && !s[2] && s[1] >= today)
        .map((s) => ({ race: r, session: s })),
    );
  const month = p.get("month") || "all",
    day = p.get("day") || "all";
  const monthRaces = races.filter(
    (r) => month === "all" || bjDate(r.date, r.time)?.slice(5, 7) === month,
  );
  const show = monthRaces.filter(
    (r) => day === "all" || bjDate(r.date, r.time)?.slice(8, 10) === day,
  );
  return (
    <Frame>
      <Hero
        eyebrow={schedule ? "CALENDAR / 北京时间" : "RACE DESK / 赛事观察"}
        title={schedule ? "赛历" : "观赛中心"}
      >
        {schedule
          ? "从练习赛到正赛，按北京时间安排行程。"
          : "先看这一站，再追问场上发生了什么。"}
      </Hero>
      <div className="sp-row">
        <SeasonPick
          year={year}
          set={(v) => patch({ season: v, month: null, day: null })}
        />
        {schedule && (
          <label>
            月份{" "}
            <select
              value={month}
              onChange={(e) => patch({ month: e.target.value, day: null })}
            >
              <option value="all">全部</option>
              {[
                ...new Set(
                  races
                    .map((r) => bjDate(r.date, r.time)?.slice(5, 7))
                    .filter(Boolean),
                ),
              ]
                .sort()
                .map((m) => (
                  <option key={m}>{m}</option>
                ))}
            </select>
          </label>
        )}
        {schedule && (
          <label>
            日期{" "}
            <select
              aria-label="日期"
              value={day}
              onChange={(e) => patch({ day: e.target.value })}
            >
              <option value="all">全部</option>
              {[
                ...new Set(
                  monthRaces
                    .map((r) => bjDate(r.date, r.time)?.slice(8, 10))
                    .filter(Boolean),
                ),
              ]
                .sort()
                .map((d) => (
                  <option key={d}>{d}</option>
                ))}
            </select>
          </label>
        )}
      </div>
      {schedule && (
        <small>
          按正赛北京时间的月、日筛选；未公布具体时刻时保留源赛历日期（北京换日未确定）。周末各场次分别展示。
        </small>
      )}
      {!year ? (
        <p>没有这个赛季，可重新选择。</p>
      ) : !sea ? (
        <Load state={state} />
      ) : (
        <>
          {!schedule && (
            <section className="sp-feature">
              <div className="sp-kicker">
                {next
                  ? "NEXT / 下一站"
                  : last
                    ? "REVIEW / 最近正式分类"
                    : "赛历 · 无确认结果"}
              </div>
              {next || last ? (
                <>
                  <h2>{raceName((next || last)!)}</h2>
                  <p>
                    {next
                      ? bj(next.date, next.time) + " 正赛 · 预定"
                      : winnerLabel(last!) +
                        (last?.winners.length === 1 ? " 获胜" : "")}
                  </p>
                  <Link
                    to={href(
                      year,
                      (next || last)!.round,
                      next ? "overview" : "recap",
                    )}
                  >
                    进入分站 →
                  </Link>
                </>
              ) : (
                <p>此快照尚无可确认赛果或后续会话。</p>
              )}
              {upcoming && (
                <p>
                  下一节：{sessionNames[upcoming.session[0]]} ·{" "}
                  {bj(upcoming.session[1], upcoming.session[2])}（北京时间）
                  <br />
                  距计划开始：{countdown(upcoming.at, now)}
                  。这是预定倒计时，不代表已授权实时赛况。
                </p>
              )}
              {dateOnly.length > 0 && (
                <p>
                  另有 {dateOnly.length}{" "}
                  节仅公布日期，未公布具体开赛时刻，不参与精确倒计时。
                  <Link
                    to={href(
                      year,
                      dateOnly[0].race.round,
                      "overview",
                      dateOnly[0].session[0],
                    )}
                  >
                    查看日期资料
                  </Link>
                </p>
              )}
              {!upcoming && (
                <p>没有已知未来开赛时刻；过计划时刻不代表比赛开始或完成。</p>
              )}
              {recent && (
                <p>
                  上一赛季最近正式分类：
                  <Link to={href(latest - 1, recent.round, "recap")}>
                    {latest - 1} {raceName(recent)} · {winnerLabel(recent)}
                  </Link>
                </p>
              )}
            </section>
          )}
          <h2>
            {year} 分站索引 <small>{show?.length} 站</small>
          </h2>
          <div className="sp-list">
            {show?.map((r) => (
              <article key={r.id}>
                <span className="sp-no">
                  R{String(r.round).padStart(2, "0")}
                </span>
                <div>
                  <Link
                    to={href(
                      year,
                      r.round,
                      r.classified ? "recap" : "overview",
                    )}
                  >
                    {raceName(r)}
                  </Link>
                  <small>
                    {bj(r.date, r.time)} ·{" "}
                    {r.sessions.some((s) => s[0] === "SPRINT")
                      ? "冲刺周末"
                      : "比赛周末"}
                  </small>
                  {schedule && (
                    <details>
                      <summary>周末场次</summary>
                      {r.sessions.map(([k, d, t]) => (
                        <div key={k}>
                          <Link to={href(year, r.round, "overview", k)}>
                            {sessionNames[k]}
                          </Link>
                          　{bj(d, t)}　<Calendar r={r} y={year} kind={k} />
                        </div>
                      ))}
                    </details>
                  )}
                </div>
                <span>
                  {r.classified
                    ? winnerLabel(r)
                    : sessionTimestamp(r.date, r.time) !== null &&
                        sessionTimestamp(r.date, r.time)! <= now
                      ? "计划时刻已过 · 暂无正式分类"
                      : r.time
                        ? "预定"
                        : "日期已公布 · 时刻待定"}
                </span>
              </article>
            ))}
          </div>
          <Source y={year} />
        </>
      )}
    </Frame>
  );
}
export function Classification({
  detail,
  session,
  y,
  r,
}: {
  detail: Detail | undefined;
  session: string;
  y: number;
  r: Race;
}) {
  const list = rows(detail?.results[session], "sessions");
  const [car, setCar] = React.useState("all");
  const { p, patch } = useQuery();
  const stage = p.get("stage") || "final";
  const china = y === 2025 && r.grandPrixId === "china" && session === "RACE";
  return (
    <section id="obs04">
      <h2>{sessionNames[session]}分类</h2>
      <label>
        结果版本{" "}
        <select
          value={stage}
          onChange={(e) => patch({ stage: e.target.value })}
        >
          {Object.entries({
            track_finish: "过线",
            provisional: "暂定",
            final: "正式",
            revised: "复审后",
          }).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {stage === "track_finish" && china ? (
        <p>
          奥康过线第 7。此处仅保留已核的名次变化，不反推整张过线表。
          <a href={cnDecision}>裁决详情</a>
        </p>
      ) : stage !== "final" ? (
        <p>此会话未收录该版本；不会用正式成绩替代。</p>
      ) : !list.length ? (
        <p>尚无这节会话的正式结果。</p>
      ) : (
        <>
          {china && (
            <p>
              正式分类：奥康从过线第 7 升至第
              5；勒克莱尔、汉密尔顿、加斯利被取消资格。
              <a href={cnDecision}>查看 FIA 原因</a>
            </p>
          )}
          <label>
            筛选车手{" "}
            <select value={car} onChange={(e) => setCar(e.target.value)}>
              <option value="all">全部</option>
              {list.map((x, i) => (
                <option key={i} value={String(x.driverId)}>
                  {display(x.driverId)}
                </option>
              ))}
            </select>
          </label>
          <Table
            caption="来源分类，不用计时顺序推算积分"
            heads={["名次", "车手", "车队", "时间 / 差距", "圈数", "积分"]}
            records={list
              .filter((x) => car === "all" || x.driverId === car)
              .map((x) => [
                x.positionText,
                <Link to={"/archive/drivers/" + x.driverId + "?season=" + y}>
                  {display(x.driverId)}
                </Link>,
                display(x.constructorId),
                x.q3 ?? x.q2 ?? x.q1 ?? x.time ?? x.gap,
                x.laps,
                x.points,
              ])}
          />
        </>
      )}
    </section>
  );
}
export function FeatureNote({ id }: { id: string }) {
  const f = features.find((v) => v[0] === id)!;
  return (
    <details id={"obs" + id} className="sp-note">
      <summary>
        {f[1]} <small>{f[4]}</small>
      </summary>
      <p>{f[2]}。</p>
      <p>
        {id === "15" ? (
          <a
            href="https://www.formula1.com/en/toolbar/broadcast-information"
            rel="noreferrer"
          >
            正规转播平台与覆盖地区 ↗
          </a>
        ) : id === "10" ? (
          "尚未启用已核权的预报服务；超出供应商预报窗口时不填值。"
        ) : id === "19" ? (
          "未获得这场逐时数据的发布许可，不显示回放控制或假想轨迹。"
        ) : (
          "此数据尚无本站发布许可；不会展示模拟值或冒充实时信息。"
        )}
      </p>
    </details>
  );
}
export function Weekend() {
  const params = useParams();
  const y = season(params.season ?? ""),
    n = /^[1-9]\d*$/.test(params.round || "") ? Number(params.round) : null;
  const { p, patch } = useQuery();
  const phase = p.get("phase") || "overview";
  const data = useFacts<Season>(y ? y + ".json" : null);
  const r = data.snap?.payload?.races.find((x) => x.round === n);
  const session = p.get("session") || "RACE";
  const d = useFacts<SessionBook>(y && r ? y + "-sessions.json" : null);
  const details = d.snap?.payload?.detail[String(n)];
  const detailLoaded = !!d.snap?.payload;
  if (!y || !n || (data.snap?.payload && !r))
    return (
      <Frame>
        <Hero eyebrow="404" title="未收录此分站" />
        <Link to="/schedule">返回赛历</Link>
      </Frame>
    );
  if (!r)
    return (
      <Frame>
        <Load state={data} />
      </Frame>
    );
  const feed = publishedFeed([y, n, session].join("/"));
  const validSession = r.sessions.some((s) => s[0] === session);
  const china = y === 2025 && r.grandPrixId === "china";
  const selected = r.sessions.find((s) => s[0] === session);
  const g =
    session === "RACE"
      ? details?.grid
      : session === "SPRINT"
        ? details?.sprintGrid
        : null;
  const fast = session === "RACE" ? rows(details?.fast, "fast") : [],
    pit = session === "RACE" ? rows(details?.pit, "pit") : [];
  return (
    <Frame>
      <Hero
        eyebrow={
          y +
          " / ROUND " +
          r.round +
          " / " +
          (r.classified ? "已公布正式分类" : "赛历预定 / 待正式结果")
        }
        title={raceName(r) + "大奖赛"}
      >
        {display(r.circuitId)}　·　正赛 {bj(r.date, r.time)}（北京时间）
      </Hero>
      <nav className="sp-tabs" aria-label="分站视图">
        {Object.entries(phases).map(([k, v]) => (
          <Link
            className={phase === k ? "active" : ""}
            aria-current={phase === k ? "page" : undefined}
            key={k}
            to={href(y, r.round, k, session)}
          >
            {v}
          </Link>
        ))}
      </nav>
      <label>
        会话{" "}
        <select
          value={validSession ? session : ""}
          onChange={(e) => patch({ session: e.target.value, stage: null })}
        >
          {!validSession && <option value="">无此会话</option>}
          {r.sessions.map(([k]) => (
            <option key={k} value={k}>
              {sessionNames[k]}
            </option>
          ))}
        </select>
      </label>
      {!validSession ? (
        <p>此站未收录所选会话。</p>
      ) : !Object.hasOwn(phases, phase) ? (
        <p>此分站没有这个视图。</p>
      ) : (
        <>
          {feed && ["timing", "recap"].includes(phase) && (
            <Instrument key={feed.key} feed={feed} />
          )}
          {phase === "overview" && (
            <>
              <section>
                <h2>周末时刻</h2>
                <Table
                  caption="全部时刻均为北京时间"
                  heads={["场次", "时间", "提醒"]}
                  records={r.sessions.map(([k, da, ti]) => [
                    sessionNames[k],
                    bj(da, ti),
                    <Calendar r={r} y={y} kind={k} />,
                  ])}
                />
              </section>
              <section>
                <h2>赛道笔记</h2>
                <p>
                  该年布局 {r.circuitLayoutId ?? "未收录"}　·　单圈{" "}
                  {r.courseLength ?? "—"} km　·　{r.turns ?? "—"} 个弯　·　正赛{" "}
                  {r.laps ?? "—"} 圈。
                </p>
                <Link to={"/archive/circuits/" + r.circuitId + "?season=" + y}>
                  查看这条赛道的分站历史 →
                </Link>
              </section>
              <section>
                <h2>发车格 · {sessionNames[session]}</h2>
                {!["RACE", "SPRINT"].includes(session) ? (
                  <p>此会话不设正赛发车格。</p>
                ) : !detailLoaded ? (
                  <Load state={d} />
                ) : (
                  <>
                    {d.snap?.quality === "stale" && <Load state={d} />}
                    {g?.length ? (
                      <Table
                        caption="同年、同站、同会话实际发车顺序"
                        heads={["发车位", "车手", "车号"]}
                        records={rows(g, "grid").map((x) => [
                          x.positionText,
                          display(x.driverId),
                          x.driverNumber,
                        ])}
                      />
                    ) : (
                      <p>此会话发车格尚未公布或未收录。</p>
                    )}
                  </>
                )}
              </section>
              <FeatureNote id="10" />
            </>
          )}
          {phase === "timing" && (
            <>
              <section>
                <h2>计时台</h2>
                <p>
                  未接入已授权实时流。{selected && bj(selected[1], selected[2])}{" "}
                  是赛历时刻，不是计时更新。
                </p>
              </section>
              {["06", "07", "08", "09", "13", "15"].map((id) => (
                <FeatureNote id={id} key={id} />
              ))}
              <section id="obs05">
                <h2>最快圈</h2>
                {session !== "RACE" ? (
                  <p>此会话未接入正式最快圈切片；不拿正赛数据代替。</p>
                ) : !detailLoaded ? (
                  <Load state={d} />
                ) : (
                  <>
                    {d.snap?.quality === "stale" && <Load state={d} />}
                    {fast.length ? (
                      <Table
                        heads={["序", "车手", "圈号", "圈时"]}
                        caption="正式最快圈；不是逐圈遥测"
                        records={fast.map((x) => [
                          x.positionText,
                          display(x.driverId),
                          x.lap,
                          x.time,
                        ])}
                      />
                    ) : (
                      <p>此会话未收录正式最快圈。</p>
                    )}
                  </>
                )}
                <p>逐圈分段未获发布许可。</p>
              </section>
            </>
          )}
          {phase === "recap" && (
            <>
              {!detailLoaded ? (
                <section id="obs04">
                  <h2>{sessionNames[session]}分类</h2>
                  <Load state={d} />
                </section>
              ) : (
                <>
                  {d.snap?.quality === "stale" && <Load state={d} />}
                  <Classification
                    key={y + "/" + n + "/" + session}
                    detail={details}
                    session={session}
                    y={y}
                    r={r}
                  />
                  <section id="obs12">
                    <h2>进站记录</h2>
                    {pit.length ? (
                      <Table
                        caption="维修区车道通过时长，不是车辆静止换胎时长"
                        heads={[
                          "车手",
                          "第几停",
                          "圈号",
                          "车道耗时",
                          "静止耗时",
                        ]}
                        records={pit.map((x) => [
                          display(x.driverId),
                          x.stop,
                          x.lap,
                          typeof x.timeMillis === "number"
                            ? (x.timeMillis / 1000).toFixed(3) + " s"
                            : "—",
                          "未收录",
                        ])}
                      />
                    ) : (
                      <p>此会话没有可发布的进站记录。</p>
                    )}
                  </section>
                </>
              )}
              {["11", "14", "19", "15"].map((id) => (
                <FeatureNote id={id} key={id} />
              ))}
              <Link
                to={
                  "/analysis?tool=pace&season=" +
                  y +
                  "&round=" +
                  r.round +
                  "&session=" +
                  encodeURIComponent(session)
                }
              >
                查看圈速分析 →
              </Link>
            </>
          )}
          {phase === "technical" && (
            <>
              <section id="obs16">
                <h2>技术文件</h2>
                <p>
                  只链接正式文件，不转载升级表与动力单元账本。部件用量不能直接当作剩余额度。
                </p>
                {y === 2026 && r.grandPrixId === "abu-dhabi" ? (
                  documents.slice(0, 2).map((x) => (
                    <p key={x.id}>
                      <a href={x.url}>{x.n} ↗</a> · 2026 阿布扎比
                    </p>
                  ))
                ) : (
                  <p>本站未收录这一站的单项技术文书。</p>
                )}
              </section>
              <section id="obs17">
                <h2>正式裁决与罚分</h2>
                <p>
                  处罚撤改、驾照罚分与到期日期：未接入获许可的完整账本。调查通知不视为判罚。
                </p>
                {china ? (
                  <a href={cnDecision}>2025 中国站 · 正式除名决定 ↗</a>
                ) : y === 2026 && r.grandPrixId === "abu-dhabi" ? (
                  <a href={documents[2].url}>{documents[2].n} ↗</a>
                ) : (
                  <a href="https://www.fia.com/documents">
                    FIA 官方文书目录 ↗
                  </a>
                )}
              </section>
            </>
          )}
        </>
      )}
      <Source y={y} />
    </Frame>
  );
}
