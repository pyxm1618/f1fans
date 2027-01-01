import React, { useEffect, useMemo, useState } from "react";
import {
  atTime,
  towerAt,
  exchangeCars,
  lapAnchors,
  controlScopeLabel,
} from "./analysis";
import { feedMoment, type FineFeed } from "./feed";
import { Table } from "./view";
export function Instrument({ feed }: { feed: FineFeed }) {
  // A mode or session change must not retain the previous replay cursor or
  // timer, even for the first render of the next authoritative snapshot.
  return (
    <InstrumentClock key={JSON.stringify([feed.key, feed.mode])} feed={feed} />
  );
}
function InstrumentClock({ feed }: { feed: FineFeed }) {
  const replay = feed.mode === "replay";
  const sourceFrames = useMemo(
    () =>
      feedMoment(feed.asOf)
        ? feed.frames.filter(
            (f) =>
              f.session === feed.key &&
              feedMoment(f.stamp) &&
              f.stamp <= feed.asOf,
          )
        : [],
    [feed],
  );
  const times = useMemo(
    () => [...new Set(sourceFrames.map((x) => x.stamp))].sort((a, b) => a - b),
    [sourceFrames],
  );
  const [tick, set] = useState(0),
    [play, setPlay] = useState(false),
    [speed, pace] = useState(1),
    [car, select] = useState(""),
    [kind, filter] = useState("all");
  const lo = times[0] ?? null,
    hi = times.at(-1) ?? null;
  const duration = lo !== null && hi !== null ? hi - lo : 0;
  // Live follows the received, authorized snapshot cutoff, not the wall
  // clock or replay cursor. Empty data has no observation clock at all.
  const clock =
    lo === null || hi === null
      ? null
      : replay
        ? Math.min(lo + tick, hi)
        : feed.asOf;
  const canPlay = replay && clock !== null && duration > 0;
  useEffect(() => {
    if (!play || !canPlay) return;
    const i = setInterval(
      () => set((n) => Math.min(duration, n + 250 * speed)),
      250,
    );
    return () => clearInterval(i);
  }, [play, speed, duration, canPlay]);
  useEffect(() => {
    if (clock === null) set(0);
    if (!canPlay || clock === hi) setPlay(false);
  }, [clock, hi, canPlay]);
  const anchors = useMemo(
    () => (replay ? lapAnchors(sourceFrames, feed.key, car, feed.asOf) : []),
    [replay, sourceFrames, feed.key, feed.asOf, car],
  );
  const visible = clock === null ? [] : atTime(sourceFrames, feed.key, clock);
  const frames =
    clock === null
      ? []
      : atTime(sourceFrames, feed.key, clock, car || undefined);
  const tower =
    clock === null
      ? []
      : towerAt(sourceFrames, feed.key, clock, feed.pitCoverage);
  const cars = [
    ...new Set([
      ...tower.map((row) => row.car),
      ...visible.flatMap(exchangeCars),
      ...(car ? [car] : []),
    ]),
  ];
  const points = frames
    .filter(
      (x) =>
        x.type === "location" &&
        typeof x.values.x === "number" &&
        typeof x.values.y === "number",
    )
    .slice(-200);
  const xs = points.map((x) => Number(x.values.x)),
    ys = points.map((x) => Number(x.values.y));
  return (
    <section>
      <h2>{replay ? "历史时钟回放" : "计时观察"}</h2>
      <p>
        {feed.source} ·{" "}
        {clock === null
          ? "暂无可验证观测时刻"
          : replay
            ? "统一时钟 " + new Date(clock).toISOString()
            : "统一时钟（源快照截止） " + new Date(clock).toISOString()}
        {!replay &&
          clock !== null &&
          hi !== null &&
          hi !== clock &&
          " · 最近实际观测 " + new Date(hi).toISOString()}
      </p>
      <div className="sp-row">
        {replay && clock !== null && lo !== null && hi !== null && (
          <>
            <button
              disabled={!canPlay}
              onClick={() => {
                if (clock >= hi) set(0);
                setPlay((v) => !v);
              }}
            >
              {play ? "暂停" : "播放"}
            </button>
            <label>
              回放时间{" "}
              <input
                aria-label="回放时间"
                type="range"
                min={0}
                max={duration}
                value={clock - lo}
                onChange={(e) => {
                  setPlay(false);
                  set(Number(e.target.value));
                }}
              />
            </label>
            <label>
              倍速{" "}
              <select value={speed} onChange={(e) => pace(+e.target.value)}>
                {[1, 2, 4, 8].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </>
        )}
        <label>
          选择车辆{" "}
          <select value={car} onChange={(e) => select(e.target.value)}>
            <option value="">全部</option>
            {cars.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        {replay && clock !== null && lo !== null && (
          <label>
            回放圈（选车后定位圈末）{" "}
            <select
              aria-label="回放圈"
              disabled={!anchors.length}
              value={String(anchors.find((r) => r.stamp === clock)?.lap ?? "")}
              onChange={(e) => {
                const anchor = anchors.find(
                  (r) => String(r.lap) === e.target.value,
                );
                if (!anchor) return;
                setPlay(false);
                set(anchor.stamp - lo);
              }}
            >
              <option value="">
                {!car
                  ? "请先选择车辆"
                  : !anchors.length
                    ? "无可靠圈末时标"
                    : "定位到已记录的圈末"}
              </option>
              {anchors.map((r) => (
                <option key={r.lap} value={String(r.lap)}>
                  第 {r.lap} 圈
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          事件类别{" "}
          <select value={kind} onChange={(e) => filter(e.target.value)}>
            <option value="all">全部</option>
            {Object.keys(names).map((k) => (
              <option value={k} key={k}>
                {names[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {car && points.length > 0 && (
        <svg
          role="img"
          aria-label="所选车辆截至当前时刻的局部轨迹，非GPS"
          viewBox="0 0 220 120"
        >
          <polyline
            stroke="#c4ef88"
            fill="none"
            points={points
              .map((v, i) =>
                [
                  ((xs[i] - Math.min(...xs)) /
                    (Math.max(...xs) - Math.min(...xs) || 1)) *
                    200 +
                    10,
                  110 -
                    ((ys[i] - Math.min(...ys)) /
                      (Math.max(...ys) - Math.min(...ys) || 1)) *
                      100,
                ].join(","),
              )
              .join(" ")}
          />
        </svg>
      )}
      <section aria-label="计时塔">
        <h3>计时塔 · 截至当前时刻每车最近已知状态</h3>
        <Table
          caption="同会话当前状态，不受下方日志筛选影响；进站累计须有从本场开始的完整记录"
          heads={[
            "车辆",
            "名次",
            "前车差",
            "领跑差",
            "观测圈号",
            "最近完赛圈 / 圈时",
            "最近已知胎段",
            "观测圈胎种",
            "胎龄（圈）",
            "进站次数",
            "末次进站（圈 / 车道秒 / 静止秒）",
          ]}
          records={tower
            .filter((row) => !car || row.car === car)
            .map((row) => [
              row.car,
              row.place,
              row.ahead,
              row.leader,
              row.lap,
              row.lastLapNumber === null
                ? null
                : row.lastLap === null
                  ? String(row.lastLapNumber) + " / 未提供"
                  : String(row.lastLapNumber) +
                    " / " +
                    row.lastLap.toFixed(3) +
                    " s",
              row.compound === null
                ? null
                : row.compound +
                  " · " +
                  (row.stintStart ?? "—") +
                  "-" +
                  (row.stintEnd ?? "—"),
              row.tyreCompound ?? "未知",
              row.tyreAge ?? "未知",
              row.pitCount !== null
                ? String(row.pitCount)
                : row.observedPitCount
                  ? "已观测 " + row.observedPitCount + " 次；累计未知"
                  : "累计未知",
              row.pitLap === null
                ? null
                : [
                    row.pitLap,
                    row.laneSec ?? "—",
                    row.stationarySec ?? "—",
                  ].join(" / "),
            ])}
        />
      </section>
      <section aria-label="事件日志">
        <Table
          heads={["车辆 / 范围", "观测", "字段与数值", "事件时刻（UTC）"]}
          caption="截至共同时间点最近80条筛选后事件；赛道、分区及范围未知为背景记录，不代表适用于所选车手"
          records={frames
            .filter((v) => kind === "all" || v.type === kind)
            .slice(-80)
            .map((f) => [
              f.type === "control" ? controlScopeLabel(f) : f.car || "全场",
              names[f.type],
              Object.entries(f.values)
                .map(([k, v]) => (labels[k] || k) + " " + (v ?? "未提供"))
                .join(" · "),
              new Date(f.stamp).toISOString(),
            ])}
        />
      </section>
    </section>
  );
}
const names: Record<string, string> = {
  position: "名次",
  intervals: "车距",
  location: "轨迹",
  telemetry: "遥测",
  weather: "赛道实况",
  stint: "实际用胎",
  pit: "进站",
  control: "赛控（非裁决）",
  exchange: "位置交换",
  lap: "圈速分段",
  lineSample: "弯角测量点",
  radio: "无线电条目数",
  upgrade: "升级记录",
  penalty: "正式处罚",
};
const labels: Record<string, string> = {
  place: "名次",
  layout: "布局",
  distance: "轨迹距离 m",
  age: "胎龄",
  stint: "胎段",
  deleted: "删除",
  inPit: "进站圈",
  outPit: "出站圈",
  traffic: "间距 s",
  lap: "圈号",
  ahead: "前车差",
  leader: "领跑差",
  x: "局部X",
  y: "局部Y",
  speed: "速度 km/h",
  throttle: "油门 %",
  brake: "制动（源值）",
  gear: "挡位",
  rpm: "转速 rpm",
  drs: "DRS",
  airC: "气温 ℃",
  trackC: "赛道 ℃",
  wind: "风速 m/s",
  direction: "风向 °",
  pressure: "气压 mbar",
  humidity: "湿度 %",
  rain: "降水状态",
  compound: "胎种",
  startLap: "起始圈",
  endLap: "结束圈",
  ageAtStart: "起始胎龄",
  laneSec: "车道秒数",
  stationarySec: "静止秒数",
  category: "类别",
  scope: "范围",
  flag: "旗语",
  sector: "扇区",
  exchangeFrom: "位置交换方车号",
  exchangeTo: "被换位方车号",
  exchangePosition: "来源位置（非秒）",
  cause: "原因",
  seconds: "秒",
  s1: "第1段",
  s2: "第2段",
  s3: "第3段",
  count: "数量",
  system: "部件",
  decision: "决定",
  status: "状态",
  expires: "到期",
};
