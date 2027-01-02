import React from "react";
import { Link } from "react-router-dom";
import { type Race, grantedFile } from "./data";
import data from "./historicalEnvironment.json";
import { Table, useFacts, Load } from "./view";
import { sessionTimestamp } from "./calendar";

export const hasCircuitSketch = (race: Race) =>
  Object.hasOwn(data.layouts, race.circuitLayoutId);
export function CircuitSketch({ race }: { race: Race }) {
  const info = data.layouts[race.circuitLayoutId as keyof typeof data.layouts];
  if (!info) return null;
  return (
    <figure className="sp-circuit" id="circuit-sketch">
      <img
        src={"/sport/layouts/" + race.circuitLayoutId + ".svg"}
        alt={race.circuitLayoutId + " 赛道轮廓"}
        width="500"
        height="500"
        loading="lazy"
      />
      <figcaption>
        <strong>该年真实赛道布局</strong>
        <br />
        {race.circuitLayoutId} · {race.courseLength ?? "—"} km ·{" "}
        {race.turns ?? "—"} 弯<br />
        <small>
          Jules Roy / F1DB · <a href={info.url}>源图</a> ·{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> ·
          本站反色展示；非车手轨迹、无推测车位。
        </small>
      </figcaption>
    </figure>
  );
}
type Field = {
  value: number | null;
  qualityCode: string;
  measureCode: string;
  reportType: string;
  source: string;
  sourceStation?: string;
  sourceValue?: string | null;
  cellState?: string;
};
type Observation = { time: string; fields: Record<string, Field> };
type Station = {
  station: string;
  stationName: string;
  layout: string;
  date?: string;
  raceId?: number;
  scheduledStartUTC?: string;
  coordinate: number[];
  distanceKm: number;
  sourceUrl: string;
  fileSHA256: string;
  retrievedUtc: string;
  license: string;
  licenseUrl?: string;
  provider?: string;
  observations: Observation[];
};
export type WeatherBook = {
  year: number;
  release: string;
  races: Record<string, Record<string, Station>>;
};
export function nearbyWeatherFor(
  y: number,
  race: Race,
  session: string,
  published: boolean | undefined,
  book: WeatherBook | null | undefined,
) {
  const selected = race.sessions.find((x) => x[0] === session);
  const start = sessionTimestamp(selected?.[1] ?? null, selected?.[2] ?? null);
  const candidate = book?.races[String(race.round)]?.[session];
  const liveSource =
    candidate &&
    published &&
    candidate.raceId === race.id &&
    candidate.layout === race.circuitLayoutId &&
    start !== null &&
    Date.parse(candidate.scheduledStartUTC ?? "") === start &&
    (candidate.license === "CC0 1.0" ||
      (candidate.license === "Public domain" &&
        candidate.provider === "Iowa Environmental Mesonet" &&
        candidate.licenseUrl ===
          "https://mesonet.agron.iastate.edu/disclaimer.php")) &&
    Array.isArray(candidate.observations) &&
    candidate.observations.length > 0 &&
    candidate.observations.every(
      (o) =>
        Date.parse(o.time) >= start - 3600_000 &&
        Date.parse(o.time) <= start + (session === "RACE" ? 4 : 2) * 3600_000,
    )
      ? candidate
      : undefined;
  const legacy = data.weather[
    (y + "/" + race.round) as keyof typeof data.weather
  ] as Station | undefined;
  const fallback =
    legacy &&
    session === "RACE" &&
    race.classified &&
    race.circuitLayoutId === legacy.layout &&
    race.date === legacy.date
      ? legacy
      : null;
  return liveSource ?? fallback;
}
export function NearbyWeather({
  y,
  race,
  session,
  published,
}: {
  y: number;
  race: Race;
  session: string;
  published?: boolean;
}) {
  const file = y + "-weather.json";
  const permitted = grantedFile(file);
  const snapshot = useFacts<WeatherBook>(permitted && published ? file : null);
  const selected = race.sessions.find((x) => x[0] === session);
  const start = sessionTimestamp(selected?.[1] ?? null, selected?.[2] ?? null);
  const source = nearbyWeatherFor(
    y,
    race,
    session,
    published,
    snapshot.snap?.payload,
  );
  if (!source) {
    if (published && permitted && !snapshot.snap)
      return (
        <section id="obs09">
          <h2>赛道周边气象观测</h2>
          <Load state={snapshot} />
        </section>
      );
    if (published && permitted && snapshot.snap?.status === "temporary_error")
      return (
        <section id="obs09">
          <h2>赛道周边气象观测</h2>
          <Load state={snapshot} />
        </section>
      );
    return null;
  }
  const fields = [
    "temperature",
    "relative_humidity",
    "wind_speed",
    "wind_direction",
    "sea_level_pressure",
  ] as const;
  const explicitMissing = (f: Field | undefined) =>
    f?.cellState === "quality_rejected" || f?.cellState === "explicit_missing";
  const extraFields = [
    "station_level_pressure",
    "dew_point_temperature",
    "wind_gust",
    "visibility",
  ].filter((f) =>
    source.observations.some(
      (o) => o.fields[f]?.value != null || explicitMissing(o.fields[f]),
    ),
  );
  const bj = (value: string) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(value));
  const opening = source.observations.find(
    (x) => start !== null && Date.parse(x.time) === start,
  );
  return (
    <section id="obs09">
      <h2>赛道周边气象观测</h2>
      <p>
        {source.stationName} · 站号 {source.station} · 观测站距赛道约{" "}
        {source.distanceKm} km · {session} 会话计划时点附近的实际观测
      </p>
      {opening && (
        <div className="sp-weather-key">
          <small>
            与计划开赛时刻相同的站点观测记录 · {bj(opening.time)} 北京时间
          </small>
          <strong>{opening.fields.temperature?.value ?? "—"} °C</strong>
          <span>
            相对湿度（报告值，可能由露点推导）{" "}
            {opening.fields.relative_humidity?.value ?? "—"}%　风速{" "}
            {opening.fields.wind_speed?.value ?? "—"} m/s
          </span>
        </div>
      )}
      <Table
        caption="气象站原始观测时刻（北京时间）；非赛道气温或路面温度"
        heads={[
          "时刻",
          "气温 °C",
          "湿度 %",
          "风 m/s",
          "风向 °",
          "海平面气压 hPa",
        ]}
        records={source.observations.map((o) => [
          bj(o.time),
          ...fields.map((f) => o.fields[f]?.value),
        ])}
      />
      <small>
        来源{" "}
        <a href={source.licenseUrl ?? "https://doi.org/10.25921/jp3d-3v19"}>
          {source.provider === "Iowa Environmental Mesonet"
            ? "Iowa State University · IEM 公共领域观测"
            : "NOAA NCEI GHCNh（CC0）"}
        </a>{" "}
        ·{" "}
        <a href={source.sourceUrl}>
          {source.provider === "Iowa Environmental Mesonet"
            ? "实际原始观测查询"
            : "源年档"}
        </a>{" "}
        · <Link to="/data-sources#source-refresh-health">最近测站回查状态</Link>
        。地点与赛道不同；相对湿度可能由露点与气温推导；降水量及采样区间未核实，不当作无雨。空值表示未收录或质量未通过；不插值。
      </small>
      <details>
        <summary>观测证据与质量标记</summary>
        {extraFields.length > 0 && (
          <Table
            caption="其他已记录的周边站点气象字段"
            heads={[
              "北京时间",
              ...extraFields.map(
                (f) =>
                  ({
                    station_level_pressure: "站压 hPa",
                    dew_point_temperature: "露点 °C",
                    wind_gust: "阵风 m/s",
                    visibility: "能见度 m",
                  })[f] ?? f,
              ),
            ]}
            records={source.observations.map((o) => [
              bj(o.time),
              ...extraFields.map((f) => o.fields[f]?.value),
            ])}
          />
        )}
        <p>
          站点坐标 {source.coordinate.join(", ")} · 源档 SHA256{" "}
          {source.fileSHA256} · 原件读取时刻 {source.retrievedUtc || "未记录"}
        </p>
        <Table
          caption="逐条观测字段源编号与质量标记（空质量标记不表示已确认质量，D表示推导值）"
          heads={[
            "时刻",
            "字段",
            "数值",
            "质量标记",
            "测量类型",
            "报告类型",
            "来源编号",
          ]}
          records={source.observations.flatMap((o) =>
            [...fields, ...extraFields].map((f) => [
              o.time,
              f,
              o.fields[f]?.value,
              o.fields[f]?.cellState === "quality_rejected"
                ? "来源质量标记：未采用 " + (o.fields[f]?.qualityCode ?? "")
                : o.fields[f]?.cellState === "explicit_missing"
                  ? "来源明确缺测 " + (o.fields[f]?.sourceValue ?? "")
                  : o.fields[f]?.qualityCode || "未标记",
              o.fields[f]?.measureCode || "—",
              o.fields[f]?.reportType || "—",
              o.fields[f]?.source || "—",
            ]),
          )}
        />
      </details>
    </section>
  );
}
