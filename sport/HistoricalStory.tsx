import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  display,
  rows,
  sessionNames,
  source,
  latest,
  type Detail,
  type Race,
} from "./data";
import { Table, href } from "./view";
import {
  sessionGridFinishRows,
  startPositionEvidence,
  displayStartPosition,
} from "./gridFinish";
import {
  fastestRecords,
  raceSession,
  sessionTimingFields,
} from "./sessionFacts";
import {
  editorialFor,
  exactLapEvents,
  restartAt,
  eventLapLabel,
  sprintEvent,
  localiseEditorial,
} from "./selectedRaceFacts";
import { EditorialRacePanels, SourcesList } from "./EditorialPanels";

export function RaceDigest({
  detail,
  session,
}: {
  detail: Detail;
  session: string;
}) {
  if (!["RACE", "SPRINT"].includes(session)) return null;
  const result = rows(detail.results[session], "sessions");
  const podium = result.filter((x) =>
    ["1", "2", "3"].includes(String(x.positionText)),
  );
  if (!podium.length) return null;
  return (
    <div className="sp-podium" aria-label="正式分类概览">
      {podium.map((x, i) => (
        <div key={i} className={"sp-podium-card sp-position-" + x.positionText}>
          <span className="sp-no">P{x.positionText}</span>
          <strong>{display(x.driverId)}</strong>
          <small>
            {display(x.constructorId)} ·{" "}
            {x.laps == null ? "圈数未收录" : x.laps + " 圈"}
          </small>
          <span>
            {x.positionText === "1"
              ? (x.time ?? "用时未收录")
              : (x.gap ?? x.time ?? "差距未收录")}
          </span>
          {(() => {
            const f = startPositionEvidence(detail, session, x);
            return (
              <>
                <small>初始格 {displayStartPosition(f.initial)}</small>
                <small>
                  {f.startLabel} {displayStartPosition(f.recorded)}
                </small>
                {f.shared && <small>共享驾驶记录，不认定本人起跑。</small>}
              </>
            );
          })()}
        </div>
      ))}
    </div>
  );
}
export function averageLapSpeed(lap: unknown, length?: number | null) {
  if (
    typeof lap !== "string" ||
    typeof length !== "number" ||
    !Number.isFinite(length) ||
    length <= 0
  )
    return null;
  const m = /^(?:(\d+):)?([0-5]?\d(?:\.\d+)?)$/.exec(lap);
  if (!m) return null;
  const seconds = Number(m[1] ?? 0) * 60 + Number(m[2]);
  return seconds > 0 ? ((length * 3600) / seconds).toFixed(1) : null;
}
export function FastestLaps({
  detail,
  session,
  courseLength,
}: {
  detail: Detail;
  session: string;
  courseLength?: number | null;
}) {
  if (!raceSession(session)) {
    const timing = sessionTimingFields(detail, session);
    return (
      <section id="obs05">
        <h2>{sessionNames[session]} · 已公布计时</h2>
        {timing.records.length ? (
          <Table
            caption="同一会话已公布分类时长；不是实时计时或逐圈分段"
            heads={[
              "名次",
              "车手",
              ...timing.fields.map((f) => f.label),
              "车队",
              "圈数",
            ]}
            records={timing.records.map((x) => [
              x.positionText,
              display(x.driverId),
              ...timing.fields.map((f) => x[f.key]),
              display(x.constructorId),
              x.laps,
            ])}
          />
        ) : (
          <p>此会话未收录已公布分类计时。</p>
        )}
      </section>
    );
  }
  const table = fastestRecords(detail, session);
  if (!table.length)
    return (
      <section id="obs05">
        <h2>最快圈</h2>
        <p>此会话未收录正式最快圈。</p>
      </section>
    );
  return (
    <section id="obs05">
      <h2>最快圈 · {sessionNames[session]}</h2>
      <Table
        heads={[
          "序",
          "车手",
          "圈号",
          "圈时",
          "距最快圈",
          "距上一个最快圈",
          "估算圈均速度 km/h",
        ]}
        caption="正式最快圈；不是逐圈遥测"
        records={table.map((x) => [
          x.positionText,
          display(x.driverId),
          x.lap,
          x.time,
          x.gap,
          x.interval,
          averageLapSpeed(x.time, courseLength),
        ])}
      />
      <small>
        圈均速度按当年赛道长度 ÷
        来源圈时计算，不是瞬时极速；缺少长度或标准圈时不计算。
      </small>
      {session === "SPRINT" && (
        <small>
          补充来源：
          <a href={source(latest)?.url}>F1DB {source(latest)?.tag}</a> ·
          已核同站冲刺身份 · CC BY 4.0
        </small>
      )}
    </section>
  );
}
export function RaceReviewTables({
  detail,
  session,
  y,
  round,
}: {
  detail: Detail;
  session: string;
  y: number;
  round: number;
}) {
  if (!["RACE", "SPRINT"].includes(session)) return null;
  const grid = rows(
    session === "RACE" ? detail.grid : detail.sprintGrid,
    "grid",
  );
  const qualifyingTiming = sessionTimingFields(
    detail,
    session === "RACE" ? "QUALIFYING" : "SQ",
  );
  const qualifying = qualifyingTiming.records;
  if (!grid.length && !qualifying.length) return null;
  return (
    <section id="grid-finish-review">
      <h2>从排位到正式成绩</h2>
      {grid.length > 0 && (
        <Table
          caption="初始格和正式分类唯一对齐后的净排名变化；不是超车次数"
          heads={[
            "初始发车格",
            "车手",
            "车队",
            "分类记载发车位",
            "正式名次",
            "净变化",
            "记录说明",
          ]}
          records={sessionGridFinishRows(detail, session, round)
            .sort(
              (a, b) =>
                (/^\d+$/.test(a.grid ?? "") ? Number(a.grid) : Infinity) -
                (/^\d+$/.test(b.grid ?? "") ? Number(b.grid) : Infinity),
            )
            .map((x) => [
              displayStartPosition(x.grid, false),
              x.driver ? (
                <Link to={"/archive/drivers/" + x.driver + "?season=" + y}>
                  {display(x.driver)}
                </Link>
              ) : (
                "—"
              ),
              display(x.constructor),
              displayStartPosition(x.recordedStart, false),
              x.final,
              x.gain === null
                ? null
                : x.gain > 0
                  ? "+" + x.gain
                  : String(x.gain),
              x.note,
            ])}
        />
      )}
      {qualifying.length > 0 && (
        <details>
          <summary>查看排位各阶段 · {qualifying.length} 条正式记录</summary>
          <Table
            caption="同一比赛周末排位来源时长"
            heads={[
              "名次",
              "车手",
              ...qualifyingTiming.fields.map((f) => f.label),
            ]}
            records={qualifying.map((x) => [
              x.positionText,
              display(x.driverId),
              ...qualifyingTiming.fields.map((f) => x[f.key]),
            ])}
          />
          <Link
            to={href(
              y,
              round,
              "recap",
              session === "RACE" ? "QUALIFYING" : "SQ",
            )}
          >
            进入排位分类 →
          </Link>
        </details>
      )}
      <p>
        <Link to={"/standings?season=" + y}>赛季积分</Link> ·{" "}
        <Link to={"/analysis?tool=compare&season=" + y + "&round=" + round}>
          车手与车队比较
        </Link>
      </p>
    </section>
  );
}
export function HistoricalReplay({
  detail,
  session,
  y,
  round,
  race,
}: {
  detail: Detail;
  session: string;
  y: number;
  round: number;
  race: Race;
}) {
  const leading = detail.historicalExtras?.[session]?.leading;
  const [picked, setPicked] = useState(1);
  if (!leading || !("rows" in leading) || !leading.rows.length) return null;
  const segs = rows(leading.rows, "lead"),
    total = leading.laps;
  const lap = Math.min(total, Math.max(1, picked));
  const segment = segs.find(
    (x) =>
      typeof x.fromLap === "number" &&
      typeof x.toLap === "number" &&
      x.fromLap <= lap &&
      x.toLap >= lap,
  );
  const driverTotals = new Map<
    string,
    { driver: any; team: any; no: any; laps: number }
  >();
  for (const x of segs) {
    const key = JSON.stringify([x.driverId, x.constructorId, x.driverNumber]);
    const prior = driverTotals.get(key);
    driverTotals.set(key, {
      driver: x.driverId,
      team: x.constructorId,
      no: x.driverNumber,
      laps: (prior?.laps || 0) + Number(x.lapsLed),
    });
  }
  const pits = session === "RACE" ? rows(detail.pit, "pit") : [];
  const stops = pits.filter((x) => x.lap === lap);
  const retired = rows(detail.results[session], "sessions").filter(
    (x) =>
      x.laps === lap &&
      !!x.reasonRetired &&
      !["DNS", "DNQ", "DNPQ", "DNP", "WD", "EX", "DNA", "DQ", "DSQ"].includes(
        String(x.positionText),
      ),
  );
  const editorial = editorialFor(y, race, session, detail);
  const events = exactLapEvents(editorial.events, lap);
  const restarts = restartAt(editorial.events, lap);
  const sprint =
    y === 2026 && round === 2 && session === "SPRINT" && lap === sprintEvent.lap
      ? sprintEvent
      : null;
  const fast = rows(
    session === "RACE" ? detail.fast : detail.historicalExtras?.SPRINT?.fast,
    "fast",
  ).filter((x) => x.lap === lap);
  const palette = [
    "#b9ef7e",
    "#72d5ff",
    "#f5bd75",
    "#eab1ef",
    "#d3c7ff",
    "#f2e08c",
    "#9dd3c4",
  ];
  const colors = new Map(
    [...driverTotals.keys()].map((x, i) => [x, palette[i % palette.length]]),
  );
  return (
    <section id="lap-replay" aria-label="按圈历史复盘">
      <div className="sp-kicker">RACE STORY / 历史事实</div>
      <h2>逐圈领跑与赛后事件</h2>
      <div className="sp-replay-card">
        <div className="sp-replay-head">
          <strong>
            第 {lap} / {total} 圈
          </strong>
          <span>
            {segment ? display(segment.driverId) + " 领跑" : "未收录领跑者"}
          </span>
        </div>
        <div className="sp-lead-track" aria-label="领跑圈段">
          {segs.map((x, i) => (
            <button
              key={i}
              title={
                display(x.driverId) + " · " + x.fromLap + "–" + x.toLap + " 圈"
              }
              aria-label={
                display(x.driverId) +
                " 第 " +
                x.fromLap +
                " 至 " +
                x.toLap +
                " 圈"
              }
              aria-pressed={x === segment}
              style={{
                flexGrow: Number(x.lapsLed),
                background: colors.get(
                  JSON.stringify([x.driverId, x.constructorId, x.driverNumber]),
                ),
              }}
              onClick={() => setPicked(Number(x.fromLap))}
            />
          ))}
        </div>
        <div className="sp-replay-controls">
          <button disabled={lap <= 1} onClick={() => setPicked(lap - 1)}>
            上一圈
          </button>
          <input
            type="range"
            aria-label="历史圈号"
            min="1"
            max={total}
            value={lap}
            onChange={(e) => setPicked(Number(e.target.value))}
          />
          <button disabled={lap >= total} onClick={() => setPicked(lap + 1)}>
            下一圈
          </button>
        </div>
        <div className="sp-events" aria-live="polite">
          {segment && segment.fromLap === lap && lap !== 1 && (
            <p>
              本圈领跑记录变为 {display(segment.driverId)}；不推断位置交换原因。
            </p>
          )}
          {stops.map((x, i) => (
            <p key={"pit" + i}>
              {display(x.driverId)} · 第 {x.stop ?? "—"} 停 ·{" "}
              {typeof x.timeMillis === "number"
                ? (x.timeMillis / 1000).toFixed(3) + " 秒"
                : "车道耗时未收录"}
            </p>
          ))}
          {fast.map((x, i) => (
            <p key={"fast" + i}>
              {display(x.driverId)} · 本场个人最快圈 {x.time ?? "时间未收录"}
            </p>
          ))}
          {retired.map((x, i) => (
            <p key={"ret" + i}>
              正式分类另记录 {display(x.driverId)} 完成 {lap} 圈、退赛原因{" "}
              {String(x.reasonRetired)}；这不是退赛发生时间。
            </p>
          ))}
          {events.map((e) => (
            <p key={e.id}>
              {eventLapLabel(e)}：{localiseEditorial(e.summary)}{" "}
              <SourcesList sources={e.sources} />
            </p>
          ))}
          {restarts.map((e) => (
            <p key={"restart" + e.id}>
              独立核得本圈恢复比赛；{localiseEditorial(e.summary)}{" "}
              <SourcesList sources={e.sources} />
            </p>
          ))}
          {sprint && (
            <p>
              {sprint.text} <a href={sprint.url}>官方报道 ↗</a>
            </p>
          )}
          {!events.length &&
            !restarts.length &&
            !sprint &&
            !retired.length &&
            !stops.length &&
            !fast.length &&
            !(segment?.fromLap === lap && lap !== 1) && (
              <p>已收录数据中，本圈除领跑外无进站或最快圈事件。</p>
            )}
        </div>
      </div>
      <div className="sp-lead-totals" aria-label="领跑圈数">
        {[...driverTotals.entries()]
          .sort((a, b) => b[1].laps - a[1].laps)
          .map(([k, x]) => (
            <div key={k}>
              <span style={{ background: colors.get(k) }} />
              <strong>{display(x.driver)}</strong>
              <small>
                {x.no}号 · {display(x.team)}
              </small>
              <b>{x.laps} 圈</b>
            </div>
          ))}
      </div>
      <EditorialRacePanels
        facts={editorial}
        onLap={(n) => {
          setPicked(n);
          const node = document.querySelector("#lap-replay .sp-replay-card");
          node?.scrollIntoView({ block: "center", behavior: "auto" });
        }}
      />
      <details>
        <summary>全部 {segs.length} 段领跑历史</summary>
        <Table
          caption="源记录领跑范围（含首末圈）"
          heads={["从", "至", "车手", "车号", "领跑圈数"]}
          records={segs.map((x) => [
            x.fromLap,
            x.toLap,
            display(x.driverId),
            x.driverNumber,
            x.lapsLed,
          ])}
        />
      </details>
      <small>
        领跑来源：
        <a href={source(latest)?.url}>F1DB {source(latest)?.tag}</a>
        （CC BY
        4.0），已核比赛、会话身份、圈段连续性及实际完成圈。进站采用稳定版正式车道记录；不含全车轨迹、逐圈全车间距、完整赛道净超车记录或实时计时。
      </small>
    </section>
  );
}
