import React from "react";
import { type Race } from "./data";
import data from "./historicalEnvironment.json";
import { Table } from "./view";

export function CircuitSketch({ race }: { race: Race }) {
  const info = data.layouts[race.circuitLayoutId as keyof typeof data.layouts];
  if (!info) return null;
  return (
    <figure className="sp-circuit">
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
export function NearbyWeather({
  y,
  race,
  session,
}: {
  y: number;
  race: Race;
  session: string;
}) {
  const source =
    data.weather[(y + "/" + race.round) as keyof typeof data.weather];
  if (
    !source ||
    session !== "RACE" ||
    !race.classified ||
    race.circuitLayoutId !== source.layout ||
    race.date !== source.date
  )
    return null;
  const fields = [
    "temperature",
    "relative_humidity",
    "wind_speed",
    "wind_direction",
    "sea_level_pressure",
  ] as const;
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
    (x) => x.time === race.date + "T" + race.time + ":00Z",
  );
  return (
    <section id="obs09">
      <h2>赛道周边气象观测</h2>
      <p>
        {source.stationName} · 站号 {source.station} · 观测站距赛道约{" "}
        {source.distanceKm} km
      </p>
      {opening && (
        <div className="sp-weather-key">
          <small>
            与计划开赛时刻相同的站点实测 · {bj(opening.time)} 北京时间
          </small>
          <strong>{opening.fields.temperature.value ?? "—"} °C</strong>
          <span>
            相对湿度（报告值，可能由露点推导）{" "}
            {opening.fields.relative_humidity.value ?? "—"}%　风速{" "}
            {opening.fields.wind_speed.value ?? "—"} m/s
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
          ...fields.map((f) => o.fields[f].value),
        ])}
      />
      <small>
        来源{" "}
        <a href="https://doi.org/10.25921/jp3d-3v19">NOAA NCEI GHCNh（CC0）</a>{" "}
        · <a href={source.sourceUrl}>源年档</a>
        。地点与赛道不同；相对湿度可能由露点与气温推导；降水量及采样区间未核实，不当作无雨。空值表示未收录或质量未通过；不插值。
      </small>
      <details>
        <summary>观测证据与质量标记</summary>
        <p>
          站点坐标 {source.coordinate.join(", ")} · 源档 SHA256{" "}
          {source.fileSHA256}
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
            fields.map((f) => [
              o.time,
              f,
              o.fields[f].value,
              o.fields[f].qualityCode || "未标记",
              o.fields[f].measureCode || "—",
              o.fields[f].reportType || "—",
              o.fields[f].source || "—",
            ]),
          )}
        />
      </details>
    </section>
  );
}
