import React from "react";
import { display, type Detail, type Race } from "./data";
import {
  editorialFor,
  editorialCredits,
  eventKinds,
  eventLapLabel,
  eventUncertainty,
  localiseEditorial,
} from "./selectedRaceFacts";
import { Table } from "./view";

type Scope = ReturnType<typeof editorialFor>;
const compound: Record<string, string> = {
  soft: "软",
  medium: "中性",
  hard: "硬",
  intermediate: "半雨",
  wet: "全雨",
};
export function SourcesList({ sources }: { sources: string[] }) {
  return (
    <span className="sp-editorial-links">
      {sources.map((source, i) => (
        <React.Fragment key={source}>
          {i > 0 ? " · " : ""}
          <a href={source} target="_blank" rel="noreferrer">
            来源 {i + 1} ↗
          </a>
        </React.Fragment>
      ))}
    </span>
  );
}
export function EditorialCredit() {
  return (
    <small>
      精选独立事实整理（CC BY-SA 4.0）：
      <a href="https://www.kaggle.com/datasets/jtrotman/formula-1-race-events">
        jtrotman Formula 1 Race Events（作者 CC0）
      </a>
      、Wikipedia 贡献者（
      <a href={editorialCredits.wikiLicense}>CC BY-SA 4.0</a>），及 F1DB（Marcel
      Overdijk 与贡献者，CC BY
      4.0）；本站选择、交叉核实、中文整理并保留不确定性，未复制报道正文。
      <a href="/sport/editorial-facts-2026.json">
        独立事实资产、完整署名与来源历史
      </a>
    </small>
  );
}
export function EditorialRacePanels({
  facts,
  onLap,
}: {
  facts: Scope;
  onLap: (lap: number) => void;
}) {
  const { events, strategies, context } = facts;
  if (!events.length && !strategies.length && !context.length) return null;
  return (
    <>
      {events.length > 0 && (
        <section id="selected-race-events" aria-label="有出处的比赛事件">
          <div className="sp-kicker">SELECTED FACTS / 有出处的赛况</div>
          <h2>精选历史赛控与赛况事实</h2>
          <p>只列交叉核对的个别事件，此表不是完整赛控流水或次数统计。</p>
          <div className="sp-event-cards">
            {events.map((e) => (
              <article key={e.id} data-event={e.id}>
                <div className="sp-event-heading">
                  <strong>{eventKinds[e.kind]}</strong>
                  <span>{eventLapLabel(e)}</span>
                </div>
                <p>{localiseEditorial(e.summary)}</p>
                {eventUncertainty(e) && <small>{eventUncertainty(e)}</small>}
                {e.restartLap !== null && (
                  <p>
                    独立核得第 {e.restartLap}{" "}
                    圈恢复比赛；并非安全车退回的精确时刻。
                  </p>
                )}
                <div className="sp-event-footer">
                  {e.lap !== null &&
                    e.precision !== "occurrence_and_reported_lap" &&
                    e.placement === "race" && (
                      <button onClick={() => onLap(e.lap!)}>
                        查看第 {e.lap} 圈
                      </button>
                    )}
                  {e.restartLap !== null && (
                    <button onClick={() => onLap(e.restartLap!)}>
                      看恢复圈
                    </button>
                  )}
                  <SourcesList sources={e.sources} />
                </div>
              </article>
            ))}
          </div>
          <EditorialCredit />
        </section>
      )}
      {strategies.length > 0 && (
        <section id="tyre-strategy" aria-label="精选轮胎策略">
          <h2>精选轮胎策略</h2>
          <p>
            比赛公开报道的用胎顺序与 F1DB
            实际进站记录分别保留；不自动把轮胎报道绑定到某个进站圈，胎龄未知。
          </p>
          <Table
            caption="部分车手报道策略；不是完整胎段遥测/库存"
            heads={["车手", "报道用胎顺序", "F1DB 进站圈", "来源情况"]}
            records={strategies.map((t) => [
              display(t.driver),
              t.reportedSequence
                .map(
                  (s, i) =>
                    (t.reportedCondition[i] === "used"
                      ? "旧"
                      : t.reportedCondition[i] === "new"
                        ? "新"
                        : "") +
                    compound[s] +
                    "胎",
                )
                .join(" → "),
              t.sourcePitLaps.map((n) => "第 " + n + " 圈").join("、"),
              t.conflict === "compound_and_pit_lap"
                ? "报道互有冲突"
                : t.conflict === "pit_lap_only"
                  ? "进站圈报道有差异"
                  : "公开报道；实际进站独立核对",
            ])}
          />
          {strategies.map((t) => (
            <p className="sp-strategy-note" key={t.driver}>
              <strong>{display(t.driver)}</strong>：{t.note}{" "}
              <SourcesList sources={t.sources} />
            </p>
          ))}
          {context.map((c, i) => (
            <p key={i}>
              {localiseEditorial(c.summary)} <SourcesList sources={c.sources} />
            </p>
          ))}
          <EditorialCredit />
        </section>
      )}
    </>
  );
}
