import React, { useState } from "react";
import { cleanPace, compareLines, type Observation } from "./analysis";
export function PaceNotebook({
  laps,
  session,
  cars,
  geometryByCar,
}: {
  laps: Observation[];
  session: string;
  cars: string[];
  geometryByCar?: Record<string, { layout: string; d: number; v: number }[]>;
}) {
  const [car, setCar] = useState(cars[0] || ""),
    [other, setOther] = useState(cars[1] || ""),
    [compound, tyre] = useState("MEDIUM"),
    [age, maxAge] = useState("20"),
    [gap, setGap] = useState("1"),
    [at, distance] = useState("100");
  const option = (c: string) =>
    cleanPace(laps, {
      session,
      car: c,
      compound,
      minAge: 0,
      maxAge: Number(age),
      clearGap: Number(gap),
    });
  const a = option(car),
    b = option(other);
  const valid =
    age.trim() !== "" &&
    gap.trim() !== "" &&
    Number.isInteger(+age) &&
    +age >= 0 &&
    Number.isFinite(+gap) &&
    +gap >= 0;
  const geometry =
    car !== other &&
    geometryByCar?.[car]?.length &&
    geometryByCar?.[other]?.length
      ? [geometryByCar[car], geometryByCar[other]]
      : null;
  const corner =
    geometry && at.trim() !== "" && Number.isFinite(+at)
      ? compareLines(geometry[0], geometry[1], +at)
      : null;
  return (
    <>
      <details open={laps.length > 0}>
        <summary>筛选可比条件</summary>
        <div className="sp-inputs">
          {(
            [
              ["车手 A", car, setCar],
              ["车手 B", other, setOther],
            ] as const
          ).map(([l, v, s]) => (
            <label key={l}>
              {l}
              <select
                disabled={!cars.length}
                value={v}
                onChange={(e) => s(e.target.value)}
              >
                {!cars.length && <option value="">无授权样本</option>}
                {cars.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          ))}
          <label>
            胎种{" "}
            <select value={compound} onChange={(e) => tyre(e.target.value)}>
              {["SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            最大胎龄（圈）{" "}
            <input
              type="number"
              min="0"
              value={age}
              onChange={(e) => maxAge(e.target.value)}
            />
          </label>
          <label>
            最低前车间隔（秒）{" "}
            <input
              type="number"
              step="0.1"
              min="0"
              value={gap}
              onChange={(e) => setGap(e.target.value)}
            />
          </label>
        </div>
      </details>
      {!valid ? (
        <p>请填写有效胎龄与间隔。</p>
      ) : !cars.length ? (
        <p>本站没有可发布的逐圈样本。当前可比样本 0，不输出推断。</p>
      ) : car === other ? (
        <p>请选择不同车手。</p>
      ) : (
        <>
          <dl>
            {[a, b].map((v, i) => (
              <React.Fragment key={i}>
                <dt>
                  {i === 0 ? car : other} · {v.n} 个可比圈 / 排除 {v.excluded}{" "}
                  圈
                </dt>
                <dd>
                  中位圈时：
                  {v.medianSeconds === null
                    ? "样本不足"
                    : v.medianSeconds.toFixed(3) + " 秒"}
                  ；同一胎段变化：
                  {v.stintSecondsPerLap === null
                    ? "样本不足"
                    : v.stintSecondsPerLap.toFixed(3) + " 秒/圈"}
                  {v.duplicateReceipts > 0 && (
                    <small>；相同回执去重 {v.duplicateReceipts} 条</small>
                  )}
                  {v.conflictingLaps > 0 && (
                    <small>
                      ；{v.conflictingLaps} 圈记录冲突且无已验更正，已排除
                    </small>
                  )}
                  {v.unidentifiedRows > 0 && (
                    <small>；{v.unidentifiedRows} 条圈身份不明，不计样本</small>
                  )}
                </dd>
              </React.Fragment>
            ))}
          </dl>
          <p>{a.limitations}</p>
        </>
      )}
      {geometry && (
        <label>
          同布局轨迹距离（米）{" "}
          <input
            type="number"
            value={at}
            onChange={(e) => distance(e.target.value)}
          />
        </label>
      )}
      <p>
        弯角速度差：
        {corner == null
          ? "缺少获权同布局、同距离速度记录，无法比较。"
          : corner.toFixed(2) + " km/h（A 减 B）"}
      </p>
    </>
  );
}
