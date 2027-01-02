import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { type Race, sessionNames } from "./data";
import { sessionTimestamp } from "./calendar";
import {
  boundForecast,
  readForecastCache,
  mergeForecastCaches,
  mergeForecastReceipts,
  type ForecastCache,
} from "./forecastCache";
import snapshots from "./raceForecasts.json";
export function ForecastContext({
  y,
  race,
  session,
}: {
  y: number;
  race: Race;
  session: string;
}) {
  const [remote, setRemote] = useState<ForecastCache | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const planned = race.sessions.find((s) => s[0] === session);
  const when = sessionTimestamp(planned?.[1] ?? null, planned?.[2] ?? null);
  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const timer = setInterval(sync, 1000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  useEffect(() => {
    if (!planned || when === null || when <= Date.now() || race.classified)
      return;
    let live = true;
    const controller = new AbortController();
    let pending = false,
      queued = false;
    const read = async () => {
      if (!live || when <= Date.now()) return;
      if (pending) {
        queued = true;
        return;
      }
      pending = true;
      try {
        const v = await readForecastCache(controller.signal);
        if (live) {
          setRemote((previous) =>
            mergeForecastCaches(previous, v, Date.now(), {
              year: y,
              race,
              session,
            }),
          );
          setReadFailed(false);
        }
      } catch {
        if (live) setReadFailed(true);
      } finally {
        pending = false;
        if (queued && live) {
          queued = false;
          void read();
        }
      }
    };
    read();
    const timer = setInterval(read, 5 * 60_000);
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [y, race.round, race.classified, race.circuitLayoutId, session, when]);
  if (!planned || when === null || when <= now || race.classified) return null;
  const identity = [y, race.round, session].join("/");
  const current = boundForecast(
    remote?.entries[identity],
    y,
    race,
    session,
    now,
  );

  const snapshot = mergeForecastReceipts(
      boundForecast(
        (snapshots as Record<string, unknown>)[identity],
        y,
        race,
        session,
        now,
      ),
      current,
    ),
    data = snapshot?.data;
  const names: Record<string, string> = {
    temperature: "气温",
    humidity: "湿度",
    windU: "东西风分量",
    windV: "南北风分量",
    precipitation: "累计降水",
  };
  const states = data?.fieldStatus ?? {};
  const pendingFields = Object.keys(names).filter(
    (k) =>
      !data?.fields[k] &&
      !["source_nodata", "not_applicable"].includes(states[k]?.state),
  );
  const explicit = Object.keys(names).filter(
    (k) => states[k]?.state === "source_nodata",
  );
  const retained = Object.keys(names).filter(
    (k) => states[k]?.state === "retained" || !!states[k]?.retryReason,
  );
  const bj = (s: string) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(s));
  return (
    <section id="obs10">
      <h2>赛前气象预报</h2>
      {data ? (
        <>
          <div className="sp-weather-key">
            <small>
              NOAA GFS 0.25° 网格模型 · {sessionNames[session]} · 有效{" "}
              {bj(data.validUTC)}（北京时间）
            </small>
            {data.fields.temperature && (
              <strong>{data.fields.temperature.value.toFixed(1)} °C</strong>
            )}
            {data.fields.humidity && (
              <span>预测湿度 {data.fields.humidity.value.toFixed(1)}%</span>
            )}
            {data.windSpeedMps !== undefined && (
              <span>
                预测风速 {data.windSpeedMps.toFixed(1)} m/s{" "}
                {data.windFromDegrees != null
                  ? "来向 " + data.windFromDegrees.toFixed(0) + "°"
                  : ""}
              </span>
            )}
            {data.fields.precipitation && (
              <span>
                {bj(data.fields.precipitation.accumulationStartUTC!)} 至{" "}
                {bj(data.validUTC)} 累计预测水量{" "}
                {data.fields.precipitation.value.toFixed(1)} kg/m²
              </span>
            )}
            <small>
              模型起报 {bj(data.issuedUTC)}
              （北京时间）。
              {readFailed ? "缓存读取暂时失败，沿用未过期的同场预报。" : ""}
              有效时刻与计划会话时刻最多相差90分钟，不是赛道实测。
            </small>
            {!!pendingFields.length && (
              <small role="status">
                部分字段暂缺：{pendingFields.map((k) => names[k]).join("、")}
                ；未取得已核预报，下轮重试，不补零。
              </small>
            )}
            {!!explicit.length && (
              <small>
                来源模型明确缺测：{explicit.map((k) => names[k]).join("、")}
                ；不显示数值或推断缺测原因。
              </small>
            )}
            {!!retained.length && (
              <small role="status">
                同一预报批次已核字段保留，本次回查未重新取得：
                {retained.map((k) => names[k]).join("、")}。
              </small>
            )}
            {data.sourceRevision && (
              <small>来源原件已修订，仅采用本次已核字段，不混合旧版。</small>
            )}
            {data.revisionPending && (
              <small role="status">
                新索引回执不完整，保留上一同场已核批次；不混合不同索引。
              </small>
            )}
            {states.precipitation?.state === "not_applicable" && (
              <small>模型起报时没有对应累计降水区间。</small>
            )}
          </div>
        </>
      ) : (
        <p>
          {sessionNames[session]}：
          {when - now > 384 * 3600_000
            ? "超出 GFS 模型最远 16 天预报时段；现在没有比赛日预报。"
            : "未取得该会话有效预报缓存；来源未到、尚未刷新或暂时失败，不填造数值。"}
        </p>
      )}
      {remote && (
        <small>
          自动采集最近检查 {bj(remote.checkedUTC)}（北京时间）
          {remote.status?.[identity]?.state === "unavailable"
            ? data
              ? "；新检查暂不可用，展示仍在时效内的已核同场预报。"
              : "；该会话暂无来源数据。"
            : ""}
        </small>
      )}
      <small>
        <a href="https://registry.opendata.aws/noaa-gfs-bdp-pds/">
          NOAA GFS 免费公开模型数据
        </a>{" "}
        自动缓存读取；有有效同场预报才显示。气象网格预报不等于实测赛道气温。
        <Link to={"/data-sources?season=" + y + "#obs10"}>覆盖说明 →</Link>
      </small>
    </section>
  );
}
