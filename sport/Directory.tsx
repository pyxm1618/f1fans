import React, { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  display,
  winnerLabel,
  latest,
  rows,
  bj,
  releases,
  type Season,
  type Profiles,
  type SessionBook,
} from "./data";
import { standingChoices, trendMatch } from "./standingIdentity";
import { relations, relationLabel } from "./relations";
import { bjDate } from "./calendar";
import { features } from "./features";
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
  const { year, p, patch } = useQuery();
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
export function Archive() {
  const params = useParams(),
    { p, patch, year } = useQuery();
  const profiles = useFacts<Profiles>("archive.json");
  const group = params.group || p.get("group") || "drivers";
  const id = params.id;
  const key = group === "teams" ? "constructors" : group;
  const y = group === "seasons" && id ? Number(id) : year;
  const sea = useFacts<Season>(
    y && /^\d{4}$/.test(String(y)) ? y + ".json" : null,
  );
  const individual = group === "drivers" || group === "teams";
  const book = useFacts<SessionBook>(
    individual && id && y && /^\d{4}$/.test(String(y))
      ? y + "-sessions.json"
      : null,
  );
  const a = profiles.snap?.payload,
    s = sea.snap?.payload;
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
            未收录此对象。<Link to="/archive">返回资料</Link>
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
                  value={y || ""}
                  onChange={(e) => patch({ season: e.target.value })}
                >
                  {!years.includes(y) && (
                    <option value={y || ""}>{y} · 未有档案记录</option>
                  )}
                  {[...years].reverse().map((i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
              </label>
            )}
            {group === "seasons" && (
              <p>
                车手冠军：{display(a.champions[id]?.[0], a)}　车队冠军：
                {display(a.champions[id]?.[1], a, "constructors")}
              </p>
            )}
            {s ? (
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
                <Link
                  key={i}
                  to={
                    "/archive/" +
                    group +
                    "/" +
                    i +
                    (group === "seasons"
                      ? ""
                      : "?season=" +
                        (a.seasons[key + ":" + i]?.at(-1) || latest))
                  }
                >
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
export function Sources() {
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
          使用。本站筛选字段、中文化、按赛季切片和计算；并非上游背书。获取日期：2027-01-01。授权不涵盖任何第三方影像或音频。
        </p>
        {releases.map((x) => (
          <p key={x.tag}>
            <a href={x.url}>{x.tag}</a> · {x.schema} ·{" "}
            {x.published.slice(0, 10)} ·{" "}
            {x.tag.includes("beta")
              ? "仅预定赛历及报名关系，可能调整"
              : "正式历史快照"}
          </p>
        ))}
      </section>
      <section>
        <h2>高级项目为什么不能实时看？</h2>
        <p>
          历史研究接口连通不等于取得在中国公开分发的授权。本站不从浏览器调用非商业研究源；即时遥测、无线电、赛道测量与赛前天气均未开通公开分发。FIA
          资料只链接，不搬运文件。研究验证与公开产品严格分离。
        </p>
      </section>
      <Table
        caption="21 项覆盖目录"
        heads={["功能", "可用程度", "入口"]}
        records={features.map(([id, title, desc, section, status]) => [
          title,
          status,
          <Link
            to={
              section === "standings"
                ? "/standings"
                : section === "archive"
                  ? "/archive"
                  : ["pace", "strategy", "compare"].includes(section)
                    ? "/analysis?tool=" + section
                    : href(2026, 23, section) + "#obs" + id
            }
          >
            查看 →
          </Link>,
        ])}
      />
    </Frame>
  );
}
