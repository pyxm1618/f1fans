import React from "react";
import { display, rows, type Detail, type Race } from "./data";
import { Table } from "./view";
const direction: Record<string, string> = {
  CLOCKWISE: "顺时针",
  ANTI_CLOCKWISE: "逆时针",
};
const formats: Record<string, string> = {
  KNOCKOUT: "分段淘汰",
  ONE_LAP: "单圈",
  TWO_LAP: "双圈",
};
export function RaceSpecifications({
  race,
  session,
}: {
  race: Race;
  session: string;
}) {
  const sprint = session === "SPRINT";
  const distance = sprint ? race.sprintRaceDistance : race.distance;
  const laps = sprint ? race.sprintRaceLaps : race.laps;
  const plannedLaps = sprint
    ? race.sprintRaceScheduledLaps
    : race.scheduledLaps;
  const plannedDistance = sprint
    ? race.sprintRaceScheduledDistance
    : race.scheduledDistance;
  return (
    <section id="race-specifications">
      <h2>赛站规格与实际赛程</h2>
      <dl className="sp-specs">
        <div>
          <dt>方向</dt>
          <dd>
            {race.direction
              ? (direction[race.direction] ?? race.direction)
              : "—"}
          </dd>
        </div>
        <div>
          <dt>赛道类型</dt>
          <dd>{race.circuitType ?? "—"}</dd>
        </div>
        <div>
          <dt>
            {sprint ? "冲刺" : "正赛"}
            {race.classified ? "源记载圈数" : "计划圈数"}
          </dt>
          <dd>{laps ?? "—"}</dd>
        </div>
        <div>
          <dt>{race.classified ? "源记载赛程距离" : "计划赛程距离"}</dt>
          <dd>{distance == null ? "—" : distance + " km"}</dd>
        </div>
        {plannedLaps != null && (
          <div>
            <dt>另记计划圈数</dt>
            <dd>{plannedLaps}</dd>
          </div>
        )}
        {plannedDistance != null && (
          <div>
            <dt>另记计划距离</dt>
            <dd>{plannedDistance} km</dd>
          </div>
        )}
        <div>
          <dt>排位制度</dt>
          <dd>
            {race.qualifyingFormat
              ? (formats[race.qualifyingFormat] ?? race.qualifyingFormat)
              : "—"}
          </dd>
        </div>
        {race.sprintQualifyingFormat && (
          <div>
            <dt>冲刺排位制度</dt>
            <dd>
              {formats[race.sprintQualifyingFormat] ??
                race.sprintQualifyingFormat}
            </dd>
          </div>
        )}
      </dl>
      <small>
        F1DB 同场规格和源记录；计划值非实际赛果，距离非单车完赛里程。
      </small>
    </section>
  );
}
export function AdditionalClassification({
  detail,
  session,
}: {
  detail: Detail;
  session: string;
}) {
  if (!["RACE", "SPRINT"].includes(session)) return null;
  const list = rows(detail.results[session], "sessions");
  if (!list.length) return null;
  return (
    <details className="sp-note" id="classification-extra">
      <summary>完整源分类字段（排位/车型供应、退赛原因、最快圈及荣誉）</summary>
      <Table
        caption="同场分类源补充字段；轮胎供应商不是胎种或胎龄"
        heads={[
          "车手",
          "排位名次",
          "动力单元供应",
          "轮胎供应商",
          "完成圈数",
          "被套圈差",
          "退赛原因",
          "最快圈",
          "当日车手",
          "大满贯",
        ]}
        records={list.map((x) => [
          display(x.driverId),
          x.qualificationPositionText,
          display(x.engineManufacturerId),
          display(x.tyreManufacturerId),
          x.laps,
          x.gapLaps,
          x.reasonRetired,
          x.fastestLap === true ? "是" : x.fastestLap === false ? "否" : null,
          x.driverOfTheDay === true
            ? "是"
            : x.driverOfTheDay === false
              ? "否"
              : null,
          x.grandSlam === true ? "是" : x.grandSlam === false ? "否" : null,
        ])}
      />
      <small>
        空值是来源未提供；退赛原因沿用原来源事实，不推断实际退赛车辆发生时间。
      </small>
    </details>
  );
}
export function DriverOfDay({
  detail,
  session,
}: {
  detail: Detail;
  session: string;
}) {
  if (session !== "RACE") return null;
  const list = rows(detail.dotd, "dotd");
  if (!list.length) return null;
  return (
    <section id="driver-of-day">
      <h2>当日最佳车手 · 观众票选</h2>
      <Table
        caption="F1DB 真实已收录投票结果；非全部选票，不将缺失比例补齐"
        heads={["名次", "车手", "车队", "得票比例"]}
        records={list.map((x) => [
          x.positionText,
          display(x.driverId),
          display(x.constructorId),
          typeof x.percentage === "number" ? x.percentage + "%" : null,
        ])}
      />
    </section>
  );
}
