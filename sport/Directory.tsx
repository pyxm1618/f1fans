import React, { useState, useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { startPositionEvidence, displayStartPosition } from "./gridFinish";
import {
  display,
  seasons,
  winnerLabel,
  latest,
  lastHistoricalSeason,
  rows,
  bj,
  releases,
  grantedFile,
  type Season,
  type Profiles,
  type SessionBook,
} from "./data";
import { profileHref, profileSeason } from "./navigation";
import { standingChoices, trendMatch } from "./standingIdentity";
import { relations, relationLabel } from "./relations";
import { bjDate } from "./calendar";
import { features } from "./features";
import { RefreshHealth } from "./RefreshHealth";
import {
  dynamicSourceLink,
  namedSourceLinks,
  type SourceLink,
  type SourceScope,
} from "./sourceNavigation";
import { type WeatherBook } from "./HistoricalEnvironment";
import {
  readForecastCache,
  mergeForecastCaches,
  type ForecastCache,
} from "./forecastCache";
import {
  Frame,
  Hero,
  Table,
  useFacts,
  useQuery,
  Source,
  raceName,
  SeasonPick,
  href,
  Load,
} from "./view";
export function Standings() {
  const { year, p, patch } = useQuery(lastHistoricalSeason);
  const kind = p.get("group") === "teams" ? "ts" : "ds";
  const data = useFacts<Season>(year ? year + ".json" : null),
    book = useFacts<SessionBook>(year ? year + "-sessions.json" : null);
  const list = rows(data.snap?.payload?.[kind], kind),
    key = kind === "ts" ? "constructorId" : "driverId",
    leader = list[0]?.points;
  const choices = standingChoices(list, kind);
  const chosen = p.get("entry") ?? choices[0]?.id ?? "";
  const current = choices.find((x) => x.id === chosen);
  return (
    <Frame>
      <Hero eyebrow="SEASON TABLE / 冠军积分" title="积分榜">
        按赛季和正式分类查看，不用历史积分冒充当前排名。
      </Hero>
      <div className="sp-row">
        <SeasonPick
          year={year}
          set={(v) => patch({ season: v, entry: null })}
        />
        <label>
          类别{" "}
          <select
            value={kind}
            onChange={(e) =>
              patch({
                group: e.target.value === "ts" ? "teams" : "drivers",
                entry: null,
              })
            }
          >
            <option value="ds">车手</option>
            <option value="ts">车队</option>
          </select>
        </label>
      </div>
      {!year ? (
        <p>无此赛季</p>
      ) : !data.snap?.payload ? (
        <Load state={data} />
      ) : !list.length ? (
        <section>
          <h2>{year} 暂无正式积分</h2>
          <p>积分表为空。不会自动跳到旧赛季。</p>
          <Link to={"/standings?season=" + (year - 1)}>主动查看上一赛季 →</Link>
        </section>
      ) : (
        <>
          <Table
            caption={year + " 赛季正式积分"}
            heads={["名次", kind === "ds" ? "车手" : "车队", "积分", "距榜首"]}
            records={list.map((x) => [
              x.positionText,
              <Link
                to={
                  "/archive/" +
                  (kind === "ds" ? "drivers" : "teams") +
                  "/" +
                  x[key] +
                  "?season=" +
                  year
                }
              >
                {choices.find((c) => c.row === x)?.label ?? display(x[key])}
              </Link>,
              x.points,
              typeof leader === "number" && typeof x.points === "number"
                ? leader - x.points
                : "—",
            ])}
          />
          <section>
            <h2>逐站走势</h2>
            <label>
              对象{" "}
              <select
                value={current?.id ?? ""}
                onChange={(e) => patch({ entry: e.target.value })}
              >
                {!current && <option value="">请选择精确积分身份</option>}
                {choices.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            {!current ? (
              <p>请选择精确积分身份，不自动选择同名构造商。</p>
            ) : current.ambiguous ? (
              <p>
                此身份无法唯一追踪；保留最终名次 {current.row?.positionText}
                、积分 {current.row?.points}，不推断逐站沿革。
              </p>
            ) : book.snap?.payload ? (
              <Table
                caption="截至各站同一积分身份的积分；缺失或不唯一不回填"
                heads={["分站", "排名", "累计积分"]}
                records={data.snap.payload.races.map((r) => {
                  const x = trendMatch(
                    current,
                    rows(
                      book.snap?.payload?.detail[String(r.round)]?.[kind],
                      kind,
                    ),
                  );
                  return [raceName(r), x?.positionText, x?.points];
                })}
              />
            ) : (
              <Load state={book} />
            )}
          </section>
        </>
      )}
      {year && <Source y={year} />}
    </Frame>
  );
}
const ids = {
  drivers: "车手",
  teams: "车队",
  circuits: "赛道",
  seasons: "赛季",
};
/** A lead is a ranking from the published season table, not a title.
 * Each confirmed title is independently projected from F1DB's explicit
 * season championshipWon flag by the importer. */
function SeasonChampionship({
  a,
  id,
  season,
}: {
  a: Profiles;
  id: string;
  season: Season | null | undefined;
}) {
  return (
    <p data-testid="season-championship">
      {(["ds", "ts"] as const).map((kind, index) => {
        const name = kind === "ds" ? "车手" : "车队";
        const key = kind === "ds" ? "driverId" : "constructorId";
        const title = a.champions[id]?.[index];
        const group = kind === "ds" ? "drivers" : "constructors";
        let label: React.ReactNode;
        if (title) {
          label = (
            <>
              {name}冠军：{display(title, a, group)}
            </>
          );
        } else if (!season) {
          label = <>{name}：积分资料待读取，冠军未确认</>;
        } else {
          const standings = rows(season[kind], kind);
          const leaders = standings.filter((r) => r.positionText === "1");
          const lead =
            leaders.length === 1 && typeof leaders[0][key] === "string"
              ? leaders[0]
              : null;
          const choice =
            lead &&
            standingChoices(standings, kind).find((c) => c.row === lead);
          label = lead ? (
            <>
              {name}积分领先：{choice?.label ?? display(lead[key], a, group)}
              {typeof lead.points === "number" && "（" + lead.points + " 分）"}
              ；冠军尚未由来源确认
            </>
          ) : standings.length ? (
            <>{name}：榜首身份待确认，冠军未确认</>
          ) : (
            <>{name}：暂无已公布积分</>
          );
        }
        return (
          <React.Fragment key={kind}>
            {index > 0 && "　"}
            <span data-championship={kind}>{label}</span>
          </React.Fragment>
        );
      })}
    </p>
  );
}
export function Archive() {
  const params = useParams(),
    { p, patch, year } = useQuery(lastHistoricalSeason);
  const profiles = useFacts<Profiles>("archive.json");
  const group = params.group || p.get("group") || "drivers";
  const id = params.id;
  const key = group === "teams" ? "constructors" : group;
  const a = profiles.snap?.payload;
  const requested = p.get("season");
  const y = id ? (a ? profileSeason(a, group, id, requested) : null) : year;
  // Materialize the selected auto year on a direct entity URL, replacing only
  // this history entry. Every in-app navigation surface then shares the scope.
  useEffect(() => {
    if (
      id &&
      group !== "seasons" &&
      a?.profiles[key]?.[id] &&
      requested === null &&
      y !== null
    )
      patch({ season: String(y) }, { replace: true });
  }, [id, group, key, a, requested, y]);
  const sea = useFacts<Season>(
    y && /^\d{4}$/.test(String(y)) ? y + ".json" : null,
  );
  const individual = group === "drivers" || group === "teams";
  const book = useFacts<SessionBook>(
    individual && id && y && /^\d{4}$/.test(String(y))
      ? y + "-sessions.json"
      : null,
  );
  const s = sea.snap?.payload;
  const related =
    s && book.snap?.payload
      ? relations(s, book.snap.payload).filter((x) =>
          group === "drivers" ? x.driver === id : x.team === id,
        )
      : [];
  const partnerIds =
    individual && s
      ? [
          ...new Set([
            ...s.roster
              .filter((r) => r[group === "teams" ? 1 : 0] === id)
              .map((r) => r[group === "teams" ? 0 : 1]),
            ...related.map((r) => (group === "teams" ? r.driver : r.team)),
          ]),
        ]
      : [];

  const teammateCounts = new Map<string, number>();
  if (group === "drivers" && id && book.snap?.payload) {
    for (const d of Object.values(book.snap.payload.detail)) {
      const all = rows(d.results.RACE, "sessions");
      const own = all.filter((v) => v.driverId === id);
      for (const name of new Set(
        all
          .filter(
            (v) =>
              typeof v.driverId === "string" &&
              v.driverId !== id &&
              own.some((x) => x.constructorId === v.constructorId),
          )
          .map((v) => String(v.driverId)),
      )) {
        teammateCounts.set(name, (teammateCounts.get(name) || 0) + 1);
      }
    }
  }
  const teammate = [...teammateCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const query = (p.get("search") || "").toLowerCase();
  const name = id
    ? a?.profiles[key]?.[id]
      ? display(id, a, key)
      : group === "seasons" && a?.champions[id]
        ? id
        : null
    : null;
  const years = id ? a?.seasons[key + ":" + id] || [] : [];
  const matches = s
    ? s.races.filter(
        (r) =>
          group === "seasons" ||
          (group === "circuits"
            ? r.circuitId === id
            : related.some((x) => x.round === r.round)),
      )
    : [];
  return (
    <Frame>
      <Hero
        eyebrow="ARCHIVE / 数据档案"
        title={id ? name || "档案查询" : "赛事资料"}
      >
        依据当季名册及实际会话分类。名单、测试、正式分类不等于确认发车。
      </Hero>
      {!Object.hasOwn(ids, group) ? (
        <p>无此资料分类。</p>
      ) : !a ? (
        <Load state={profiles} />
      ) : id ? (
        !name ? (
          <p>
            未收录此对象。
            <Link to={y ? "/archive?season=" + y : "/archive"}>返回资料</Link>
          </p>
        ) : (
          <>
            <p>
              {ids[group]} · {id}
            </p>
            {group !== "seasons" && (
              <label>
                档案赛季{" "}
                <select
                  aria-label="档案赛季"
                  value={y || ""}
                  onChange={(e) => patch({ season: e.target.value })}
                >
                  {!years.includes(y) && (
                    <option value={y || ""}>
                      {y ? y + " · 未有档案记录" : "无此赛季"}
                    </option>
                  )}
                  {[...years].reverse().map((i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
              </label>
            )}
            {group !== "seasons" &&
              y &&
              years.includes(y) &&
              !a.observedSeasons[key + ":" + id]?.includes(y) && (
                <p>
                  该季仅有已收录报名或赛历资料，暂无已公布会话分类；不代表实际参赛。
                </p>
              )}
            {group === "seasons" && (
              <SeasonChampionship a={a} id={id} season={s} />
            )}
            {!y ? (
              <p>无此赛季。请选择有效档案赛季。</p>
            ) : s ? (
              <>
                {individual && (
                  <p>
                    名册及已收录会话中的相关
                    {group === "drivers" ? "构造商" : "车手"}：
                    {partnerIds.length
                      ? partnerIds.map((i) => display(i)).join(" / ")
                      : "未收录"}
                  </p>
                )}
                {teammate && (
                  <p>
                    <Link
                      to={
                        "/analysis?tool=compare&season=" +
                        y +
                        "&a=" +
                        encodeURIComponent(id ?? "") +
                        "&b=" +
                        encodeURIComponent(teammate[0])
                      }
                    >
                      与 {display(teammate[0])} 同季比较
                    </Link>
                    （{teammate[1]}站同构造商正式分类记录）
                  </p>
                )}
                {individual && !book.snap?.payload ? (
                  <Load state={book} />
                ) : matches.length ? (
                  <Table
                    caption="同年同站关系；名单、练习与正式分类分别呈现"
                    heads={
                      individual
                        ? ["分站", "日期", "冠军", "关系依据"]
                        : ["分站", "日期", "冠军"]
                    }
                    records={matches.map((r) => {
                      const rr = related.filter((x) => x.round === r.round);
                      const raceResults = rr.some((x) =>
                        x.records.some((v) => v.session === "RACE"),
                      );
                      const first = rr.flatMap((x) => x.records).at(0);
                      const link =
                        individual && !raceResults && first
                          ? href(y, r.round, "recap", first.session)
                          : href(
                              y,
                              r.round,
                              r.classified ? "recap" : "overview",
                            );
                      const core: React.ReactNode[] = [
                        <Link to={link}>{raceName(r)}</Link>,
                        bjDate(r.date, r.time) + (r.time ? "" : " · 时刻待定"),
                        winnerLabel(r),
                      ];
                      if (individual)
                        core.push(
                          group === "drivers" ? (
                            rr.map((x) => (
                              <div key={x.team}>
                                {display(x.team)} · {relationLabel(x)}
                                {(() => {
                                  const d =
                                    book.snap?.payload?.detail[String(r.round)];
                                  if (!d) return null;
                                  const results = rows(
                                    d.results.RACE,
                                    "sessions",
                                  ).filter(
                                    (v) =>
                                      v.driverId === id &&
                                      v.constructorId === x.team,
                                  );
                                  if (results.length !== 1) return null;
                                  const one = results[0];
                                  const start = startPositionEvidence(
                                    d,
                                    "RACE",
                                    one,
                                  );
                                  const same = (v: any) =>
                                    v.driverId === id &&
                                    v.constructorId === x.team &&
                                    v.driverNumber === one.driverNumber;
                                  const fastest = rows(d.fast, "fast").filter(
                                    same,
                                  );
                                  const pit = rows(d.pit, "pit").filter(same);
                                  return (
                                    <small className="sp-driver-detail">
                                      初始格{" "}
                                      {displayStartPosition(start.initial)} ·{" "}
                                      {start.startLabel}
                                      {start.shared
                                        ? "（非本人起跑认定）"
                                        : ""}{" "}
                                      {displayStartPosition(start.recorded)} ·
                                      正式分类 {String(one.positionText ?? "—")}{" "}
                                      · 积分 {String(one.points ?? "—")} ·
                                      最快圈{" "}
                                      {fastest.length === 1
                                        ? String(fastest[0].time ?? "—")
                                        : "—"}{" "}
                                      · 进站{" "}
                                      {one.pitStops === null
                                        ? "—"
                                        : String(one.pitStops)}{" "}
                                      {pit.length
                                        ? "（已收录第 " +
                                          pit
                                            .map(
                                              (p) =>
                                                p.lap +
                                                " 圈" +
                                                (typeof p.timeMillis ===
                                                "number"
                                                  ? " " +
                                                    (
                                                      p.timeMillis / 1000
                                                    ).toFixed(3) +
                                                    " 秒"
                                                  : ""),
                                            )
                                            .join("、") +
                                          "）"
                                        : ""}
                                    </small>
                                  );
                                })()}
                              </div>
                            ))
                          ) : (
                            <details>
                              <summary>
                                {rr.length} 条同站车手关系（点击展开）
                              </summary>
                              {rr.map((x) => (
                                <div key={x.driver}>
                                  <Link
                                    to={
                                      "/archive/drivers/" +
                                      x.driver +
                                      "?season=" +
                                      y
                                    }
                                  >
                                    {display(x.driver)}
                                  </Link>{" "}
                                  · {relationLabel(x)}
                                </div>
                              ))}
                            </details>
                          ),
                        );
                      return core;
                    })}
                  />
                ) : (
                  <p>
                    {individual && partnerIds.length
                      ? "有赛季名单关系，但没有可定位到具体分站的分类/报名记录；不据此判断实际参赛。"
                      : "本站无可定位到具体分站的资料记录。"}
                  </p>
                )}
                {individual && s.technical && (
                  <details className="sp-note">
                    <summary>
                      赛季报名技术档案（车架 / 发动机 / 轮胎供应商）
                    </summary>
                    <Table
                      caption={
                        s.year +
                        "赛季报名资料；仅列已收录型号及明确轮次，不能推算每站升级或剩余额度"
                      }
                      heads={["构造商", "车架", "发动机", "轮胎供应商"]}
                      records={s.technical
                        .filter((t) =>
                          group === "teams"
                            ? t.constructorId === id
                            : partnerIds.includes(t.constructorId),
                        )
                        .map((t) => [
                          display(t.constructorId),
                          ...[t.chassis, t.engines, t.tyres].map((xs) =>
                            xs.length
                              ? xs
                                  .map(
                                    (x) =>
                                      display(x.id) +
                                      (x.rounds?.length
                                        ? "（R" + x.rounds.join(",") + "）"
                                        : "（未标具体轮次）"),
                                  )
                                  .join(" / ")
                              : null,
                          ),
                        ])}
                    />
                  </details>
                )}
              </>
            ) : (
              <Load state={sea} />
            )}
          </>
        )
      ) : (
        <>
          <div className="sp-row">
            <label>
              赛季{" "}
              <select
                aria-label="赛季"
                value={
                  requested === null
                    ? "auto"
                    : year === null
                      ? requested
                      : String(year)
                }
                onChange={(e) =>
                  patch({
                    season: e.target.value === "auto" ? null : e.target.value,
                  })
                }
              >
                <option value="auto">自动 · 最近有实际资料</option>
                {requested !== null && year === null && (
                  <option value={requested}>无此赛季</option>
                )}
                {seasons.map((v) => (
                  <option key={v} value={v}>
                    {v}
                    {v > lastHistoricalSeason ? " · 预定" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              档案分类{" "}
              <select
                value={group}
                onChange={(e) => patch({ group: e.target.value, search: null })}
              >
                {Object.entries(ids).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              搜索{" "}
              <input
                aria-label="搜索档案"
                value={p.get("search") || ""}
                onChange={(e) => patch({ search: e.target.value || null })}
                placeholder="例如 上海 / Shanghai"
              />
            </label>
          </div>
          {requested === null ? (
            <small>
              按对象最近有已公布会话分类的赛季打开；只有名册或赛历资料时按实际覆盖选择。
            </small>
          ) : year === null ? (
            <p>无此赛季。请重新选择。</p>
          ) : (
            <small>
              限定查看 {year} 赛季；没有该季记录的对象不会自动切换赛季。
            </small>
          )}
          {!query && s && (group === "drivers" || group === "teams") && (
            <section>
              <h2>{s.year} 正式积分榜档案入口</h2>
              <div className="sp-grid">
                {rows(
                  group === "drivers" ? s.ds : s.ts,
                  group === "drivers" ? "ds" : "ts",
                )
                  .slice(0, 24)
                  .map((r, i) => {
                    const id = String(
                      group === "drivers" ? r.driverId : r.constructorId,
                    );
                    return (
                      <Link key={i} to={profileHref(a, group, id, requested)}>
                        {r.positionText} · {display(id, a, key)}{" "}
                        <small>{r.points} 分</small>
                      </Link>
                    );
                  })}
              </div>
            </section>
          )}
          <div className="sp-grid">
            {Object.keys(
              group === "seasons" ? a.champions : a.profiles[key] || {},
            )
              .filter((i) =>
                [i, display(i, a, key), a.profiles[key]?.[i]]
                  .join(" ")
                  .toLowerCase()
                  .includes(query),
              )
              .sort((a, b) =>
                group === "seasons" ? b.localeCompare(a) : a.localeCompare(b),
              )
              .slice(0, 100)
              .map((i) => (
                <Link key={i} to={profileHref(a, group, i, requested)}>
                  {group === "seasons" ? i : display(i, a, key)}
                </Link>
              ))}
          </div>
          <small>每次最多显示 100 个匹配项，可输入姓氏、名称或 ID 查找。</small>
        </>
      )}
      {Number.isFinite(y) && <Source y={y} />}
    </Frame>
  );
}
function useSourceScope(year: number | null) {
  const season = useFacts<Season>(year ? year + ".json" : null);
  const book = useFacts<SessionBook>(year ? year + "-sessions.json" : null);
  const weatherFile =
    year && grantedFile(year + "-weather.json") ? year + "-weather.json" : null;
  const weather = useFacts<WeatherBook>(weatherFile);
  const scope: SourceScope = {
    year: year ?? 0,
    season: season.snap?.payload ?? null,
    book: book.snap?.payload ?? null,
    weather: weather.snap?.payload ?? null,
  };
  return {
    scope,
    pending:
      !!year &&
      (!season.snap || !book.snap || (!!weatherFile && !weather.snap)),
    unavailable:
      !!year &&
      ((!scope.season && !!season.snap) ||
        (!scope.book && !!book.snap) ||
        (!!weatherFile && !!weather.snap && !scope.weather)),
  };
}
export function Sources() {
  const { p, patch, year } = useQuery(latest);
  const auto = p.get("season") === null;
  const primary = useSourceScope(year);
  const historical = useSourceScope(
    auto && lastHistoricalSeason !== year && lastHistoricalSeason !== 2026
      ? lastHistoricalSeason
      : null,
  );
  const named = useSourceScope(2026);
  const scopes = [
    primary,
    ...(auto && historical.scope.year ? [historical] : []),
    ...(auto && year !== 2026 ? [named] : []),
  ];
  const [forecast, setForecast] = useState<ForecastCache | null>(null);
  const [forecastPending, setForecastPending] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let live = true;
    const ac = new AbortController();
    let active = false;
    const read = async () => {
      if (active) return;
      active = true;
      try {
        const v = await readForecastCache(ac.signal);
        if (live) setForecast((previous) => mergeForecastCaches(previous, v));
      } catch {
        /* Unavailable is not a fabricated forecast. A still-valid same-session cached receipt may remain. */
      } finally {
        if (live) setForecastPending(false);
        active = false;
      }
    };
    const sync = () => setNow(Date.now());
    read();
    sync();
    const timer = setInterval(read, 300000),
      clock = setInterval(sync, 1000);
    const visible = () => {
      sync();
      read();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      live = false;
      ac.abort();
      clearInterval(timer);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  const entries = (id: string) => {
    if (id === "15")
      return (
        <a
          href="https://www.formula1.com/en/toolbar/broadcast-information"
          rel="noreferrer"
        >
          正规转播入口 ↗
        </a>
      );
    const links: SourceLink[] = [];
    let note = "";
    let primaryUnavailable = false;
    if (id !== "11" && id !== "13") {
      if (!year) note = "无此赛季。";
      else if (id === "10" && forecastPending) note = "正在核对预报缓存…";
      else {
        for (const current of scopes) {
          if (current.pending) {
            note = "正在读取已核对的赛季资料…";
            break;
          }
          const candidate = dynamicSourceLink(id, current.scope, forecast, now);
          if (candidate) {
            links.push(candidate);
            if (current !== primary)
              note =
                (primaryUnavailable
                  ? "最新赛季资料暂不可核对；"
                  : "最新赛季暂无此项已核资料；") + "历史示例：";
            break;
          }
          if (current === primary) primaryUnavailable = current.unavailable;
        }
        if (!links.length && !note)
          note = primaryUnavailable
            ? "所选资料暂不可核对。"
            : id === "10"
              ? "当前无有效同场预报。"
              : "所选赛季暂无此项已核资料。";
      }
    }
    const originals = named.pending ? [] : namedSourceLinks(id, named.scope);
    // Historical claims keep their independent provenance, even if the
    // current year's analogous category is unavailable or has new data.
    for (const x of originals) {
      if (!links.some((l) => l.to === x.to)) links.push(x);
    }
    if (!links.length && (id === "11" || id === "13"))
      note = named.pending
        ? "正在读取2026年原始史料…"
        : "具名历史资料暂不可核对。";
    return (
      <>
        {note && <div>{note}</div>}
        {links.map((x, i) => (
          <div key={x.to}>
            <Link to={x.to}>
              {i > 0 && x.year !== year ? "历史资料 · " : ""}
              {x.label} →
            </Link>
          </div>
        ))}
      </>
    );
  };
  return (
    <Frame>
      <Hero eyebrow="PROVENANCE / 数据使用说明" title="来源与覆盖">
        赛事时间、发布时间与数据可见性是三件不同的事。本站是非官方车迷项目。
      </Hero>
      <section>
        <h2>可公开的事实快照</h2>
        <p>
          事实数据：F1DB / Marcel Overdijk 与
          <a href="https://github.com/f1db/f1db/graphs/contributors">贡献者</a>
          ，按{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">
            CC BY 4.0
          </a>{" "}
          使用。本站筛选字段、中文化、按赛季切片和计算；并非上游背书。以下显示源发行时间，更新检查时间另列。授权不涵盖任何第三方影像或音频。
        </p>
        {releases.map((x) => (
          <p key={x.tag}>
            <a href={x.url}>{x.tag}</a> · {x.schema} ·{" "}
            {x.published.slice(0, 10)} ·{" "}
            {x.tag.includes("beta")
              ? "2027 仅预定赛历及报名关系；用于补充已核历史领跑圈段、冲刺最快圈，历史正式分类仍采用稳定版"
              : "正式历史快照"}
          </p>
        ))}
      </section>
      <RefreshHealth />
      <section>
        <h2>赛道轮廓和周边气象观测</h2>
        <p>
          赛道轮廓来自 Jules Roy / F1DB · CC BY
          4.0（保留来源图形，本站反色展示）。2026全部23站、114个已有分类会话对应的周边气象观测：22站来自{" "}
          <a href="https://doi.org/10.25921/jp3d-3v19">NOAA NCEI GHCNh</a> ·{" "}
          <a href="https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc:C01688">
            CC0 1.0 元数据
          </a>
          ；巴库站采用 Iowa State University IEM 实际机场观测（
          <a href="https://mesonet.agron.iastate.edu/disclaimer.php">
            公共领域许可
          </a>
          ）。实际测站与独立会话时点附近的观测，不是赛道实测，也不能当成完整现场天气。
        </p>
      </section>
      <section>
        <h2>历史赛况精选与比赛日模型背景</h2>
        <p>
          2026赛季14站26条交叉核过的个别事实、卡塔尔与阿布扎比2站6组公开报道策略（各3组、4位不同车手）：
          <a href="/sport/editorial-facts-2026.json">
            独立 CC BY-SA 4.0 事实资产、原出处与修改说明
          </a>
          （jtrotman、Wikipedia
          贡献者、F1DB）。不同圈号冲突留空，报道胎序与F1DB真实进站圈分开；不等于完整赛控计时/胎龄数据。
        </p>
        <p>
          1167场比赛当地日模型背景来自{" "}
          <a href="/sport/modelled-weather/manifest.json">
            独立 CC BY-SA 4.0 数据切片
          </a>
          （Lap Ledger / Open-Meteo / Copernicus ERA5/ERA5-Land /
          F1DB），按比赛、布局、日期筛选；每日最高气温/全天模型降雨不能当成比赛过程中的实际温度或降雨。2026只覆盖前19站。
        </p>
      </section>
      <section>
        <h2>开赛气象预报源</h2>
        <p>
          <a href="https://registry.opendata.aws/noaa-gfs-bdp-pds/">NOAA GFS</a>{" "}
          免费公开模型数据自动采集与同场缓存已经接线，可由独立刷新任务持续运行，非实测。实际生产尚未启用；任何赛站在预报窗口之外、或没有带有效时刻的已核快照时，不显示天气数值。
        </p>
      </section>
      <section>
        <h2>高级项目为什么不能实时看？</h2>
        <p>
          历史研究接口连通不等于取得在中国公开分发的授权。本站不从浏览器调用非商业研究源；全车瞬时遥测、无线电、赛道实测等未开通公开分发；免费赛前预报已实现独立自动采集任务，线上尚未部署。赛果、积分等按公开发行版本刷新，不是完整赛中实时数据。FIA
          资料只链接，不搬运文件。研究验证与公开产品严格分离。已核的历史领跑、进站、正式分类前车差和最快圈可用于按圈复盘，不构成完整实时回放。
        </p>
      </section>
      <label>
        资料入口赛季{" "}
        <select
          aria-label="资料入口赛季"
          value={auto ? "auto" : (year ?? "")}
          onChange={(e) =>
            patch({ season: e.target.value === "auto" ? null : e.target.value })
          }
        >
          <option value="auto">自动 · 最新同类已核资料</option>
          {!auto && !year && <option value="">无此赛季</option>}
          {seasons.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </label>
      <p>
        动态入口按已发布的同类资料定位；具名历史资料始终保留实际年份、赛站及会话。缺资料不连接未有内容的位置。
      </p>
      <Table
        caption="21 项覆盖目录"
        heads={["功能", "可用程度", "数据范围", "入口"]}
        records={features.map(([id, title, desc, section, status]) => [
          <span id={"obs" + id}>{title}</span>,
          status,
          desc,
          entries(id),
        ])}
      />
    </Frame>
  );
}
