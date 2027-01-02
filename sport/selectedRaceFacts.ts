// Separately published, source-attributed CC BY-SA 4.0 editorial fact asset;
// not an official timing feed and never a complete incident ledger.
import corpus from "../public/sport/editorial-facts-2026.json";
import { rows, type Detail, type Race, tag } from "./data";
type Event = (typeof corpus.events)[number];
type Strategy = (typeof corpus.strategies)[number];
export const editorialCredits = corpus.license;
export const eventKinds: Record<string, string> = {
  SAFETY_CAR: "安全车",
  RED_FLAG: "红旗",
  VIRTUAL_SAFETY_CAR: "虚拟安全车",
  START_DELAY: "发车延迟",
  OVERTAKE: "已核实超车",
  STEWARDS_DECISION: "赛后裁决",
};
const raceNames: Record<string, string> = {
  Stroll: "斯特罗尔",
  Bearman: "比尔曼",
  Antonelli: "安东内利",
  Gasly: "加斯利",
  Lawson: "劳森",
  Hadjar: "哈贾尔",
  Leclerc: "勒克莱尔",
  Verstappen: "维斯塔潘",
  Russell: "拉塞尔",
  Hamilton: "汉密尔顿",
  Albon: "阿尔本",
  Colapinto: "科拉平托",
  Norris: "诺里斯",
  Bottas: "博塔斯",
  Piastri: "皮亚斯特里",
  Lindblad: "林德布拉德",
  Pérez: "佩雷兹",
  Câmara: "卡马拉",
  Bortoleto: "博托莱托",
  Monza: "蒙扎",
};
export const localiseEditorial = (text: string) =>
  text.replace(
    /\b(?:Stroll|Bearman|Antonelli|Gasly|Lawson|Hadjar|Leclerc|Verstappen|Russell|Hamilton|Albon|Colapinto|Norris|Bottas|Piastri|Lindblad|Pérez|Câmara|Bortoleto|Monza)\b/g,
    (n) => raceNames[n] ?? n,
  );
export function eventLapLabel(event: Event) {
  if (event.placement === "prestart") return "发车前";
  if (event.placement === "postrace") return "赛后";
  if (event.lap === null) return "发生，具体圈未核定";
  if (event.precision === "verified_during_lap")
    return "第 " + event.lap + " 圈期间";
  if (event.precision === "occurrence_and_reported_lap")
    return "报道事故圈 " + event.lap + "（不等于赛控指令圈）";
  if (
    event.precision === "official_editorial_report" ||
    event.precision === "occurrence_and_start"
  )
    return "报道发生圈 " + event.lap;
  return "第 " + event.lap + " 圈";
}
export function eventUncertainty(event: Event) {
  if (event.precision === "conflict") return "不同来源圈号冲突；不画精确起止。";
  if (event.precision === "verified_during_lap")
    return "确认该圈期间存在此事件，不确定开始及结束。";
  if (event.precision === "occurrence_and_reported_lap")
    return "公开报道的事故圈，并非旗语开始圈。";
  return "";
}
export function editorialFor(
  y: number,
  race: Race,
  session: string,
  detail: Detail,
) {
  if (
    y !== 2026 ||
    !race.classified ||
    session !== "RACE" ||
    tag(y) !== corpus.sourceRelease
  )
    return {
      events: [] as Event[],
      strategies: [] as Strategy[],
      context: [] as typeof corpus.context,
    };
  const same = (r: {
    year: number;
    round: number;
    raceId: string;
    layout: string;
    session: string;
  }) =>
    r.year === y &&
    r.round === race.round &&
    r.raceId === race.grandPrixId &&
    r.layout === race.circuitLayoutId &&
    r.session === session;
  const classification = rows(detail.results[session], "sessions"),
    pits = rows(detail.pit, "pit");
  const strategies = corpus.strategies.filter((s) => {
    if (!same(s)) return false;
    const car = classification.filter((r) => r.driverId === s.driver);
    if (car.length !== 1) return false;
    const stopLaps = pits
      .filter(
        (x) =>
          x.driverId === s.driver &&
          x.constructorId === car[0].constructorId &&
          x.driverNumber === car[0].driverNumber,
      )
      .sort((a, b) => Number(a.stop) - Number(b.stop))
      .map((x) => x.lap);
    return JSON.stringify(stopLaps) === JSON.stringify(s.sourcePitLaps);
  });
  return {
    events: corpus.events.filter(
      (e) =>
        same(e) &&
        [e.lap, e.restartLap].every(
          (n) =>
            n === null ||
            (Number.isInteger(n) && n >= 1 && n <= (race.laps ?? 0)),
        ),
    ),
    strategies,
    context: corpus.context.filter(same),
  };
}
export const exactLapEvents = (events: Event[], lap: number) =>
  events.filter(
    (e) =>
      e.placement === "race" &&
      e.lap === lap &&
      e.precision !== "occurrence_and_reported_lap",
  );
export const restartAt = (events: Event[], lap: number) =>
  events.filter((e) => e.placement === "race" && e.restartLap === lap);

// A separate previously verified sprint event, never placed on the Race stream.
export const sprintEvent = {
  lap: 13,
  text: "霍肯伯格在第13圈末停驶，随后出动安全车。",
  url: "https://www.fia.com/news/f1-russell-wins-china-sprint-after-battle-ferraris-leclerc-and-hamilton",
};
export const officialTimingArchives: Record<string, string> = {
  "2026/23":
    "https://www.fia.com/events/fia-formula-one-world-championship/season-2026/abu-dhabi-grand-prix/eventtiming-information",
};
