import { display, rows } from "./data";
import type { RaceClassification } from "./analysis";
export type Standing = {
  id: string;
  label: string;
  entity: string;
  engine: string | null;
  row: Record<string, string | number | boolean | null> | null;
  ambiguous: boolean;
  aggregate: boolean;
  kind: "ds" | "ts";
};
const str = (x: unknown) => (typeof x === "string" && x ? x : null);
export function standingChoices(
  list: ReturnType<typeof rows>,
  kind: "ds" | "ts",
  classified: RaceClassification[] = [],
): Standing[] {
  const idKey = kind === "ds" ? "driverId" : "constructorId",
    official = list.flatMap((row) => {
      const entity = str(row[idKey]);
      return entity
        ? [
            {
              entity,
              engine: kind === "ts" ? str(row.engineManufacturerId) : null,
              row,
            },
          ]
        : [];
    });
  const result: Standing[] = [];
  for (const entity of new Set([
    ...official.map((x) => x.entity),
    ...classified.map((x) => x[idKey]),
  ])) {
    const own = official.filter((x) => x.entity === entity),
      observed = classified.filter((x) => x[idKey] === entity);
    const engines = [
      ...new Set([
        ...own.map((x) => x.engine),
        ...observed.map((x) =>
          kind === "ts" ? (x.engineManufacturerId ?? null) : null,
        ),
      ]),
    ];
    const split = kind === "ts" && (own.length > 1 || engines.length > 1);
    if (split && classified.length)
      result.push({
        id: entity,
        label: display(entity) + "（构造商汇总）",
        entity,
        engine: null,
        row: null,
        ambiguous: false,
        aggregate: true,
        kind,
      });
    for (const engine of engines) {
      const match = own.filter((x) => x.engine === engine);
      for (const [index, x] of (match.length ? match : [null]).entries()) {
        const ambiguous = match.length > 1;
        const key = split
          ? "team:" +
            encodeURIComponent(JSON.stringify([entity, engine])) +
            (ambiguous ? ":" + index : "")
          : entity;
        result.push({
          id: key,
          label:
            display(entity) +
            (split
              ? engine
                ? " · " + display(engine)
                : " · 动力身份未收录"
              : "") +
            (ambiguous
              ? " · " + String(x?.row.positionText) + "（身份沿革不明）"
              : ""),
          entity,
          engine,
          row: x?.row ?? null,
          ambiguous,
          aggregate: false,
          kind,
        });
      }
    }
  }
  return result;
}
export function trendMatch(choice: Standing, list: ReturnType<typeof rows>) {
  if (choice.ambiguous || choice.aggregate || !choice.row) return null;
  const matched = list.filter((x) =>
    choice.kind === "ds"
      ? x.driverId === choice.entity
      : x.constructorId === choice.entity &&
        str(x.engineManufacturerId) === choice.engine,
  );
  return matched.length === 1 ? matched[0] : null;
}
export function comparisonRows(choice: Standing, rows: RaceClassification[]) {
  if (choice.ambiguous) return null;
  if (choice.kind === "ds")
    return rows.filter((r) => r.driverId === choice.entity);
  return rows.filter(
    (r) =>
      r.constructorId === choice.entity &&
      (choice.aggregate || (r.engineManufacturerId ?? null) === choice.engine),
  );
}
