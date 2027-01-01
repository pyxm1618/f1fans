import { forecast } from "./analysis";
// Parse an already supplied record; no outbound request, and no implicit agreement to a provider's terms.
export function ForecastReader(raw: unknown, target: string, issued: string) {
  const r = raw as {
    properties?: {
      timeseries?: {
        time: string;
        data?: { instant?: { details?: { air_temperature?: number } } };
      }[];
    };
  };
  const item = r?.properties?.timeseries?.find(
    (x) => Date.parse(x.time) === Date.parse(target),
  );
  return forecast(
    target,
    issued,
    216,
    item?.data?.instant?.details?.air_temperature ?? null,
  );
}
export type FactRecord = {
  id: string;
  ref: string;
  kind: "upgrade" | "penalty";
  published: string;
  facts: {
    count?: number;
    component?: string;
    points?: number;
    expires?: string;
    status?: string;
  };
  scope: "research" | "licensed";
};
export function legalRecord(raw: FactRecord, view: "research" | "public") {
  if (view === "public") return null; // No structured document license installed. Public UI contains official links only.
  if (
    !raw.id ||
    !/^https:\/\/(?:www\.|api\.)?fia\.com\//.test(raw.ref) ||
    !Number.isFinite(Date.parse(raw.published)) ||
    !["upgrade", "penalty"].includes(raw.kind)
  )
    return null;
  const allowed =
    raw.kind === "upgrade"
      ? ["component", "count"]
      : ["points", "expires", "status"];
  return {
    ...raw,
    facts: Object.fromEntries(
      Object.entries(raw.facts).filter(
        ([k, v]) =>
          allowed.includes(k) &&
          (typeof v === "string" ||
            (typeof v === "number" && Number.isFinite(v))),
      ),
    ),
  };
}
