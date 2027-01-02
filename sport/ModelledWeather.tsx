import React, { useState, useEffect } from "react";
import { type Race, tag } from "./data";
import manifest from "../public/sport/modelled-weather/manifest.json";
type Daily = {
  year: number;
  round: number;
  circuitId: string;
  layout: string;
  release: string;
  sourceDay: string;
  timezone: string;
  coordinate: number[];
  airMaxC: number;
  rainMm: number;
  rainHours: number;
  windMaxKmh: number;
};
export function matchedWeather(
  value: unknown,
  y: number,
  race: Race,
  session: string,
): Daily | null {
  const r = value as Daily | null;
  if (
    !r ||
    !race.classified ||
    session !== "RACE" ||
    r.year !== y ||
    r.round !== race.round ||
    r.circuitId !== race.circuitId ||
    r.layout !== race.circuitLayoutId ||
    r.release !== tag(y)
  )
    return null;
  if (
    ![r.airMaxC, r.rainMm, r.rainHours, r.windMaxKmh].every(Number.isFinite) ||
    r.rainMm < 0 ||
    r.rainHours < 0 ||
    r.rainHours > 24 ||
    r.windMaxKmh < 0
  )
    return null;
  if (
    !Array.isArray(r.coordinate) ||
    r.coordinate.length !== 2 ||
    !Number.isFinite(r.coordinate[0]) ||
    !Number.isFinite(r.coordinate[1]) ||
    Math.abs(r.coordinate[0]) > 90 ||
    Math.abs(r.coordinate[1]) > 180
  )
    return null;
  try {
    const local = race.time
      ? new Intl.DateTimeFormat("en-CA", {
          timeZone: r.timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date(race.date + "T" + race.time + ":00Z"))
      : null;
    const date = local
      ? ["year", "month", "day"]
          .map((k) => local.find((x) => x.type === k)?.value)
          .join("-")
      : race.date;
    if (date !== r.sourceDay) return null;
  } catch {
    return null;
  }
  return r;
}
export function ModelledWeather({
  y,
  race,
  session,
}: {
  y: number;
  race: Race;
  session: string;
}) {
  const hash = manifest.files[String(y) as keyof typeof manifest.files];
  const covered =
    (
      manifest.coverage[String(y) as keyof typeof manifest.coverage] as
        | number[]
        | undefined
    )?.includes(race.round) === true;
  const key = [y, race.round, session].join("/");
  const [retry, retryFetch] = useState(0);
  const [state, setState] = useState<{
    key: string;
    data: Daily | null;
    error: boolean;
  } | null>(null);
  useEffect(() => {
    if (!race.classified || session !== "RACE" || !hash || !covered) return;
    const ac = new AbortController();
    let alive = true;
    const timeout = setTimeout(() => ac.abort(), 12000);
    setState(null);
    (async () => {
      const res = await fetch("/sport/modelled-weather/" + y + ".json", {
        signal: ac.signal,
        credentials: "omit",
      });
      if (!res.ok) throw Error("historical model unavailable");
      const raw = await res.arrayBuffer();
      const actual = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", raw)),
        (x) => x.toString(16).padStart(2, "0"),
      ).join("");
      if (actual !== hash) throw Error("source digest mismatch");
      const value = JSON.parse(new TextDecoder().decode(raw));
      if (value.year !== y) throw Error("wrong model season");
      const data = matchedWeather(
        value.data?.[y + "/" + race.round],
        y,
        race,
        session,
      );
      if (!data) throw Error("source identity mismatch");
      if (alive) setState({ key, data, error: false });
    })()
      .catch(() => {
        if (alive) setState({ key, data: null, error: true });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      alive = false;
      clearTimeout(timeout);
      ac.abort();
    };
  }, [
    key,
    hash,
    covered,
    retry,
    race.classified,
    race.round,
    race.circuitId,
    race.circuitLayoutId,
    y,
    session,
  ]);
  const w = state?.key === key ? state.data : null;
  if (!w)
    return state?.key === key && state.error ? (
      <p role="status">
        已登记的当日模型资料暂时不可用。
        <button onClick={() => retryFetch((n) => n + 1)}>
          重试读取气象背景
        </button>
      </p>
    ) : null;
  return (
    <section id="modelled-weather">
      <h2>历史比赛日气象背景</h2>
      <p>
        {w.sourceDay}（当地日 · {w.timezone}） · ERA5 / ERA5-Land
        再分析网格，不是实际赛道观测或赛中实时天气。
      </p>
      <div className="sp-weather-grid">
        <div>
          <small>当日最高气温</small>
          <strong>{w.airMaxC.toFixed(1)} °C</strong>
        </div>
        <div>
          <small>全天模型降雨量</small>
          <strong>{w.rainMm.toFixed(1)} mm</strong>
        </div>
        <div>
          <small>全天模型雨时</small>
          <strong>{w.rainHours.toFixed(1)} h</strong>
        </div>
        <div>
          <small>当日最大风速</small>
          <strong>{w.windMaxKmh.toFixed(1)} km/h</strong>
        </div>
      </div>
      <small>
        赛道参考坐标 {w.coordinate.join(", ")} ·{" "}
        <a href={manifest.provenance.source}>Lap Ledger 源记录</a>（Alex
        Farley；Open-Meteo / Copernicus ERA5 / ERA5-Land，F1DB 坐标）·{" "}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">
          独立资产 CC BY-SA 4.0
        </a>{" "}
        · <a href={manifest.provenance.licenseUrl}>上游许可</a>
        ；本站核对比赛当地日期、筛选字段并转换格式。不得由全天模型雨量推断赛场湿地或比赛时降雨。
      </small>
      <details>
        <summary>模型源及 Copernicus 声明</summary>
        <p>{manifest.provenance.copernicusNotice}</p>
        <p>源文件 SHA256 {manifest.provenance.sourceSha256}</p>
      </details>
    </section>
  );
}
