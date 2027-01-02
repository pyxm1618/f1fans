import React from "react";
import { Link } from "react-router-dom";
import { type Race, sessionNames } from "./data";
import { sessionTimestamp } from "./calendar";
import { boundForecast } from "./forecastCache";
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
  const planned = race.sessions.find((s) => s[0] === session);
  const when = sessionTimestamp(planned?.[1] ?? null, planned?.[2] ?? null),
    now = Date.now();
  if (!planned || when === null || when <= now || race.classified) return null;
  const snapshot = boundForecast(
      (snapshots as Record<string, unknown>)[
        [y, race.round, session].join("/")
      ],
      y,
      race,
      session,
      now,
    ),
    data = snapshot?.data;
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
              （北京时间）。有效时刻与计划会话时刻最多相差90分钟，不是赛道实测。
            </small>
          </div>
        </>
      ) : (
        <p>
          {sessionNames[session]}：
          {when - now > 384 * 3600_000
            ? "超出 GFS 模型最远 16 天预报时段；现在没有比赛日预报。"
            : "尚未生成该会话的有证预报快照。"}
        </p>
      )}
      <small>
        <a href="https://registry.opendata.aws/noaa-gfs-bdp-pds/">
          NOAA GFS 免费公开模型数据
        </a>{" "}
        已验证有限 GRIB 记录抽取；气象网格预报不等于实测赛道气温。
        <Link to={"/data-sources?season=" + y + "#obs10"}>覆盖说明 →</Link>
      </small>
    </section>
  );
}
