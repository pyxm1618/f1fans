import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  bj,
  winnerLabel,
  season,
  latest,
  lastHistoricalSeason,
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
import { officialTimingArchives } from "./selectedRaceFacts";
import { Instrument } from "./Instrument";
import { ForecastContext } from "./ForecastContext";
import {
  sessionTimingFields,
  fastestRecords,
  hasHistoricalReplay,
  raceSession as isRaceSession,
} from "./sessionFacts";
import {
  RaceSpecifications,
  AdditionalClassification,
  DriverOfDay,
} from "./ExpandedFacts";
import { displayStartPosition } from "./gridFinish";
import { ModelledWeather } from "./ModelledWeather";
import { CircuitSketch, NearbyWeather } from "./HistoricalEnvironment";
import {
  RaceDigest,
  HistoricalReplay,
  FastestLaps,
  RaceReviewTables,
} from "./HistoricalStory";
import { documents, cnDecision } from "./features";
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
  const { p, patch, year } = useQuery(schedule ? latest : lastHistoricalSeason);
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
  const leaders = rows(sea?.ds, "ds")
    .filter((x) => ["1", "2", "3"].includes(String(x.positionText)))
    .sort((a, b) => Number(a.positionText) - Number(b.positionText));
  const upcoming = plannedNext(races, now);
  const next = upcoming?.race;
  const last = races.filter((r) => r.classified).at(-1);
  const primaryNext = last ? undefined : next;
  const recentData = useFacts<Season>(
    year > lastHistoricalSeason && !schedule
      ? lastHistoricalSeason + ".json"
      : null,
  );
  const futureData = useFacts<Season>(
    !schedule && year !== latest ? latest + ".json" : null,
  );
  const futureNext =
    year === latest
      ? upcoming
      : plannedNext(futureData.snap?.payload?.races || [], now);
  const recent = recentData.snap?.payload?.races
    .filter((r) => r.classified)
    .at(-1);
  const currentResultRace = !schedule && last ? last : null;
  const resultBook = useFacts<SessionBook>(
    currentResultRace && year ? year + "-sessions.json" : null,
  );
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
                {primaryNext
                  ? "NEXT / 下一站"
                  : last
                    ? "REVIEW / " + year + " 最近正式分类"
                    : "赛历 · 无确认结果"}
              </div>
              {primaryNext || last ? (
                <>
                  <h2>{raceName((primaryNext || last)!)}</h2>
                  <p>
                    {primaryNext
                      ? bj(primaryNext.date, primaryNext.time) + " 正赛 · 预定"
                      : winnerLabel(last!) +
                        (last?.winners.length === 1 ? " 获胜" : "")}
                  </p>
                  <Link
                    className="sp-primary-link"
                    to={href(
                      year,
                      (primaryNext || last)!.round,
                      primaryNext ? "overview" : "recap",
                    )}
                  >
                    {primaryNext ? "查看比赛周末" : "进入赛后复盘"} →
                  </Link>
                  {!primaryNext && last && resultBook.snap?.payload && (
                    <RaceDigest
                      detail={
                        resultBook.snap.payload.detail[String(last.round)]
                      }
                      session="RACE"
                    />
                  )}
                  {!primaryNext &&
                    last &&
                    (!resultBook.snap?.payload ||
                      resultBook.snap.quality === "stale") && (
                      <Load state={resultBook} />
                    )}
                </>
              ) : (
                <p>此快照尚无可确认赛果或后续会话。</p>
              )}
              <div
                className="sp-season-leaders"
                role="region"
                aria-label={year + " 赛季积分前三"}
              >
                <div className="sp-season-leaders-heading">
                  <h3>{year} 赛季积分前三 · 车手</h3>
                  <Link to={"/standings?season=" + year + "&group=drivers"}>
                    完整积分榜 →
                  </Link>
                </div>
                {leaders.length ? (
                  <ul>
                    {leaders.map((x, i) => (
                      <li key={i}>
                        <span className="sp-no">{x.positionText}</span>
                        <span>{display(x.driverId)}</span>
                        <strong>{x.points ?? "—"} 分</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>此赛季暂无已发布的积分前三，不回填其他赛季成绩。</p>
                )}
                <small>当季正式积分榜，非本场领奖台。</small>
                {state.snap?.quality === "stale" && <Load state={state} />}
              </div>
              {upcoming && primaryNext && (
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
              {!upcoming && !last && (
                <p>没有已知未来开赛时刻；过计划时刻不代表比赛开始或完成。</p>
              )}
              {recent && (
                <p>
                  上一赛季最近正式分类：
                  <Link to={href(lastHistoricalSeason, recent.round, "recap")}>
                    {lastHistoricalSeason} {raceName(recent)} ·{" "}
                    {winnerLabel(recent)}
                  </Link>
                </p>
              )}
            </section>
          )}
          {!schedule && (year !== latest || (last && upcoming)) && (
            <section className="sp-next-card" aria-label="下一赛季赛历">
              <div className="sp-kicker">NEXT / {latest} 下一站 · 预定</div>
              {futureNext ? (
                <>
                  <h2>{raceName(futureNext.race)}</h2>
                  <p>
                    {sessionNames[futureNext.session[0]]} ·{" "}
                    {bj(futureNext.session[1], futureNext.session[2])}
                    （北京时间）
                  </p>
                  <p>距计划开始：{countdown(futureNext.at, now)}</p>
                  <Link
                    to={href(
                      latest,
                      futureNext.race.round,
                      "overview",
                      futureNext.session[0],
                    )}
                  >
                    查看下一站 →
                  </Link>
                  <span>
                    　<Link to={"/schedule?season=" + latest}>完整赛历</Link>
                  </span>
                </>
              ) : !futureData.snap?.payload ? (
                <Load state={futureData} />
              ) : (
                <p>
                  暂无已知未来开赛时刻。
                  <Link to={"/schedule?season=" + latest}>查看预定赛历</Link>
                </p>
              )}
              <small>下一赛季赛历独立于 {year} 正式成绩，不表示已开赛。</small>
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
  const raceSession = ["RACE", "SPRINT"].includes(session);
  const timingFields = sessionTimingFields(detail, session).fields;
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
            heads={[
              "名次",
              "车手",
              "车队",
              ...(raceSession
                ? ["正式总时间", "距冠军", "距前车", "罚时"]
                : timingFields.map((f) => f.label)),
              "圈数",
              ...(raceSession ? ["积分"] : []),
            ]}
            records={list
              .filter((x) => car === "all" || x.driverId === car)
              .map((x) => [
                x.positionText,
                <Link to={"/archive/drivers/" + x.driverId + "?season=" + y}>
                  {display(x.driverId)}
                </Link>,
                display(x.constructorId),
                ...(raceSession
                  ? [x.time, x.gap, x.interval, x.timePenalty]
                  : timingFields.map((f) => x[f.key])),
                x.laps,
                ...(raceSession ? [x.points] : []),
              ])}
          />
        </>
      )}
    </section>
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
        <Link to={y ? "/schedule?season=" + y : "/schedule"}>返回赛历</Link>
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

  const g =
    session === "RACE"
      ? details?.grid
      : session === "SPRINT"
        ? details?.sprintGrid
        : null;
  const pit = session === "RACE" ? rows(details?.pit, "pit") : [];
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
                <CircuitSketch race={r} />
                <p>
                  该年布局 {r.circuitLayoutId ?? "未收录"}　·　单圈{" "}
                  {r.courseLength ?? "—"} km　·　{r.turns ?? "—"} 个弯　·　正赛{" "}
                  {r.laps ?? "—"} 圈。
                </p>
                <Link to={"/archive/circuits/" + r.circuitId + "?season=" + y}>
                  查看这条赛道的分站历史 →
                </Link>
              </section>
              <RaceSpecifications race={r} session={session} />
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
                        caption="同年、同站、同会话初始发车格（非实际发车位置）"
                        heads={["初始格", "车手", "车号"]}
                        records={rows(g, "grid").map((x) => [
                          displayStartPosition(
                            typeof x.positionText === "string"
                              ? x.positionText
                              : null,
                            false,
                          ),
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
              <ForecastContext y={y} race={r} session={session} />
            </>
          )}
          {phase === "timing" && (
            <>
              {detailLoaded && details && (
                <>
                  <RaceDigest detail={details} session={session} />
                  <FastestLaps
                    detail={details}
                    session={session}
                    courseLength={r.courseLength}
                  />
                  <HistoricalReplay
                    key={y + "/" + n + "/" + session}
                    detail={details}
                    session={session}
                    y={y}
                    round={r.round}
                    race={r}
                  />
                </>
              )}
              {!detailLoaded && (
                <section id="obs05">
                  <h2>
                    {isRaceSession(session) ? "最快圈" : "本节已公布计时"}
                  </h2>
                  <Load state={d} />
                </section>
              )}
              {d.snap?.quality === "stale" && <Load state={d} />}
              <NearbyWeather
                y={y}
                race={r}
                session={session}
                published={!!details?.results[session]?.length}
              />
              <ModelledWeather y={y} race={r} session={session} />
              <p className="sp-source-short">
                以上为已公布的赛后事实，不是实时计时。
                <Link to={"/data-sources?season=" + y}>
                  计时、车位、遥测等数据覆盖 →
                </Link>
              </p>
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
                  {details && <RaceDigest detail={details} session={session} />}
                  {((details &&
                    rows(details.results[session], "sessions").length > 0) ||
                    fastestRecords(details, session).length > 0 ||
                    pit.length > 0 ||
                    hasHistoricalReplay(details, session)) && (
                    <div className="sp-anchor-row">
                      {!!details &&
                        rows(details.results[session], "sessions").length >
                          0 && <a href="#obs04">正式分类</a>}
                      {isRaceSession(session) &&
                        fastestRecords(details, session).length > 0 && (
                          <a href="#obs05">最快圈</a>
                        )}
                      {!isRaceSession(session) &&
                        !!details &&
                        rows(details.results[session], "sessions").length >
                          0 && (
                          <Link to={href(y, r.round, "timing", session)}>
                            查看本节计时
                          </Link>
                        )}
                      {pit.length > 0 && <a href="#obs12">进站</a>}
                      {hasHistoricalReplay(details, session) && (
                        <a href="#lap-replay">按圈复盘</a>
                      )}
                    </div>
                  )}
                  <Classification
                    key={y + "/" + n + "/" + session}
                    detail={details}
                    session={session}
                    y={y}
                    r={r}
                  />
                  {details && (
                    <>
                      <AdditionalClassification
                        detail={details}
                        session={session}
                      />
                      <DriverOfDay detail={details} session={session} />
                      <RaceReviewTables
                        detail={details}
                        session={session}
                        y={y}
                        round={r.round}
                      />
                      {isRaceSession(session) && (
                        <FastestLaps
                          detail={details}
                          session={session}
                          courseLength={r.courseLength}
                        />
                      )}
                      <HistoricalReplay
                        key={y + "/" + n + "/" + session}
                        detail={details}
                        session={session}
                        y={y}
                        round={r.round}
                        race={r}
                      />
                    </>
                  )}
                  {session === "RACE" && (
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
                  )}
                </>
              )}
              <NearbyWeather
                y={y}
                race={r}
                session={session}
                published={!!details?.results[session]?.length}
              />
              <ModelledWeather y={y} race={r} session={session} />
              <p className="sp-source-short">
                <Link to={"/data-sources?season=" + y}>
                  轮胎、位置交换、完整遥测回放与无线电：查看数据覆盖 →
                </Link>
              </p>
              {((!!details &&
                (rows(details.results[session], "sessions").length > 0 ||
                  fastestRecords(details, session).length > 0)) ||
                !!feed) && (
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
              )}
            </>
          )}
          {["timing", "recap"].includes(phase) &&
            officialTimingArchives[y + "/" + n] && (
              <p className="sp-source-short">
                <a
                  href={officialTimingArchives[y + "/" + n]}
                  target="_blank"
                  rel="noreferrer"
                >
                  FIA 该站官方完整计时档案 ↗
                </a>{" "}
                ·
                外部原表（圈时、逐圈排名、分段、维修区、天气等），不作为本站全量数据。
              </p>
            )}
          {phase === "technical" && (
            <>
              <section id="season-technical">
                <h2>赛季报名技术资料</h2>
                {data.snap?.payload?.technical?.length ? (
                  <Table
                    caption={
                      y + "赛季车队报名型号；非同站实际升级、部件累计用量或配额"
                    }
                    heads={["构造商", "车架型号", "动力单元型号", "轮胎供应商"]}
                    records={data.snap.payload.technical.map((t) => [
                      <Link
                        to={
                          "/archive/teams/" + t.constructorId + "?season=" + y
                        }
                      >
                        {display(t.constructorId)}
                      </Link>,
                      ...[t.chassis, t.engines, t.tyres].map((xs) =>
                        xs.length
                          ? xs
                              .map(
                                (x) =>
                                  display(x.id) +
                                  (x.rounds?.length
                                    ? "（轮次 R" + x.rounds.join(",") + "）"
                                    : "（未标轮次）"),
                              )
                              .join(" / ")
                          : null,
                      ),
                    ])}
                  />
                ) : null}
              </section>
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
