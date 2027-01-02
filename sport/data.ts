import type { RaceClassification } from "./analysis";
import bundledManifest from "../public/sport/v1/manifest.json";
let manifest = bundledManifest;
let assetBase = "/sport/v1/";
let activeDigest: string | null = null;
let generation = 0;
let retainedNotice = "";
export const refreshNotice = () => retainedNotice;
export let seasons = Object.keys(manifest.seasons)
  .map(Number)
  .sort((a, b) => b - a);
export let latest = manifest.latest,
  releases = manifest.releases;
export const columns = bundledManifest.columns;
export let lastHistoricalSeason = manifest.lastHistoricalSeason;
export const refreshGeneration = () => generation;
export const activeRefreshDigest = () => activeDigest;
export const grantedFile = (file: string) =>
  Object.hasOwn(manifest.files, file);
export type Status =
  | "available"
  | "not_published"
  | "not_covered"
  | "license_required"
  | "research_only"
  | "temporary_error";
export type Snapshot<T> = {
  status: Status;
  payload: T | null;
  quality: "confirmed" | "stale" | "partial" | "scheduled";
  source: string;
  warning: string;
  retryAt?: number;
};
export type Row = (string | number | boolean | null)[];
export type Race = {
  id: number;
  round: number;
  grandPrixId: string;
  circuitId: string;
  circuitLayoutId: string;
  date: string;
  time: string | null;
  courseLength: number | null;
  laps: number | null;
  turns: number | null;
  distance?: number | null;
  scheduledLaps?: number | null;
  scheduledDistance?: number | null;
  sprintRaceLaps?: number | null;
  sprintRaceDistance?: number | null;
  sprintRaceScheduledLaps?: number | null;
  sprintRaceScheduledDistance?: number | null;
  circuitType?: string | null;
  direction?: string | null;
  qualifyingFormat?: string | null;
  sprintQualifyingFormat?: string | null;
  driversChampionshipDecider?: boolean | null;
  constructorsChampionshipDecider?: boolean | null;
  sessions: [string, string | null, string | null][];
  winners: string[];
  classified: boolean;
  forecastCoordinate?: [number, number];
};
export type Season = {
  year: number;
  release: string;
  ds: Row[];
  ts: Row[];
  roster: [
    string,
    string,
    number[],
    boolean | null,
    string | null,
    string | null,
  ][];
  races: Race[];
  technical?: {
    entrantId: string;
    constructorId: string;
    engineManufacturerId: string | null;
    chassis: { id: string; rounds: number[] | null }[];
    engines: { id: string; rounds: number[] | null }[];
    tyres: { id: string; rounds: number[] | null }[];
  }[];
};
export type Detail = {
  results: Record<string, Row[]>;
  grid: Row[];
  sprintGrid: Row[];
  fast: Row[];
  pit: Row[];
  dotd?: Row[];
  ds: Row[];
  ts: Row[];
  historicalExtras?: Record<
    string,
    {
      leading?: { laps: number; rows: Row[] } | { invalid: true };
      fast?: Row[];
    }
  >;
};
export type SessionBook = {
  year: number;
  release: string;
  detail: Record<string, Detail>;
};
export type Profiles = {
  profiles: Record<string, Record<string, string>>;
  seasons: Record<string, number[]>;
  observedSeasons: Record<string, number[]>;
  champions: Record<string, (string | null)[]>;
  championEvidence: string;
};
export const buildStamp = "2027-01-01T12:42:00Z";
export function tag(year: number) {
  return manifest.seasons[String(year) as keyof typeof manifest.seasons];
}
export function season(value: string | null, defaultYear = latest) {
  return value === null
    ? defaultYear
    : /^\d{4}$/.test(value) && seasons.includes(Number(value))
      ? Number(value)
      : null;
}
export function source(y: number) {
  return releases.find((r) => r.tag === "v" + tag(y));
}
export function rows(xs: Row[] | undefined, type: keyof typeof columns) {
  return (xs || []).map((r) =>
    Object.fromEntries(columns[type].map((k, i) => [k, r[i] ?? null])),
  );
}
export function rejectReason(s: number) {
  return s === 429
    ? "请求过于频繁"
    : s === 401 || s === 403
      ? "来源未授权"
      : s === 404
        ? "未找到同场数据"
        : "数据暂时无法获取";
}
export const unavailable = <T>(
  status: Status,
  warning: string,
): Snapshot<T> => ({
  status,
  quality: "partial",
  payload: null,
  source: "",
  warning,
});
const cache = new Map<string, Snapshot<unknown>>();
const requested = new Map<string, number>();
/** Page demand is reference-counted so a failed request from an abandoned
 * page does not permanently veto unrelated future data releases. */
export function retainFactDemand(file: string) {
  requested.set(file, (requested.get(file) || 0) + 1);
  return () => {
    const n = (requested.get(file) || 1) - 1;
    if (n > 0) requested.set(file, n);
    else requested.delete(file);
  };
}
export const peekFacts = <T>(file: string) =>
  cache.get(file) as Snapshot<T> | undefined;
const throttled = new Map<string, Snapshot<unknown>>();
const digestPattern = /^[a-f0-9]{64}$/;
const releasePattern = /^20\d{2}\.\d+\.\d+(?:-(?:beta|rc)\d+)?$/;
let checking: Promise<number> | null = null;
let queuedCheck: Promise<number> | null = null;
export function validRefreshManifest(raw: unknown, release: string) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const m = raw as typeof bundledManifest;
  if (
    m.championEvidence !== bundledManifest.championEvidence ||
    !m.files ||
    !m.seasons ||
    !m.weatherCoverage ||
    !Array.isArray(m.releases) ||
    JSON.stringify(m.columns) !== JSON.stringify(columns) ||
    !Number.isInteger(m.latest) ||
    m.latest !== bundledManifest.latest ||
    !Number.isInteger(m.lastHistoricalSeason) ||
    m.lastHistoricalSeason < lastHistoricalSeason ||
    m.lastHistoricalSeason > m.latest
  )
    return false;
  const years = Object.keys(m.seasons),
    expected = Object.keys(bundledManifest.seasons);
  if (
    years.length !== expected.length ||
    expected.some((y) => !Object.hasOwn(m.seasons, y)) ||
    m.seasons[String(m.latest) as keyof typeof m.seasons] !== release ||
    !releasePattern.test(release)
  )
    return false;
  for (const y of years) {
    const v = m.seasons[y as keyof typeof m.seasons];
    if (
      !releasePattern.test(v) ||
      (Number(y) !== m.latest &&
        v !==
          bundledManifest.seasons[y as keyof typeof bundledManifest.seasons])
    )
      return false;
    if (
      !Object.hasOwn(m.files, y + ".json") ||
      !Object.hasOwn(m.files, y + "-sessions.json")
    )
      return false;
  }
  const accepted = new Set(Object.values(m.seasons));
  if (
    m.releases.length !== accepted.size ||
    m.releases.some(
      (r) =>
        typeof r.tag !== "string" ||
        !accepted.has(r.tag.slice(1) as any) ||
        r.license !== "CC-BY-4.0" ||
        r.url !== "https://github.com/f1db/f1db/releases/tag/" + r.tag ||
        !digestPattern.test(r.sha256) ||
        !digestPattern.test(r.schemaSha256) ||
        !bundledManifest.releases.some(
          (old) =>
            old.schema === r.schema && old.schemaSha256 === r.schemaSha256,
        ),
    )
  )
    return false;
  if (!Object.hasOwn(m.files, "archive.json")) return false;
  const coverage = m.weatherCoverage as Record<string, number>;
  // A stale same-origin cache may have been generated before newly reviewed
  // full-year observations were included in this application build.
  // Do not replace a more complete reviewed fixed-year data snapshot.
  for (const [y, n] of Object.entries(bundledManifest.weatherCoverage)) {
    if (!Number.isInteger(coverage[y]) || coverage[y] < n) return false;
  }
  for (const [y, n] of Object.entries(coverage)) {
    if (
      !years.includes(y) ||
      !Number.isInteger(n) ||
      n < 1 ||
      !Object.hasOwn(m.files, y + "-weather.json")
    )
      return false;
  }
  const names = Object.keys(m.files);
  return names.every(
    (n) =>
      (n === "archive.json" ||
        ((/^20\d\d(?:-sessions|-weather)?\.json$/.test(n) ||
          /^19\d\d(?:-sessions|-weather)?\.json$/.test(n)) &&
          years.includes(n.slice(0, 4)))) &&
      digestPattern.test(m.files[n as keyof typeof m.files]),
  );
}
const maxResponse = async (r: Response, cap: number) => {
  if (!r.ok) throw Error("cache unavailable");
  const body = await r.arrayBuffer();
  if (body.byteLength > cap) throw Error("cache response exceeds bound");
  return body;
};
/** Same-origin atomically published version pointer. Missing, stale, corrupt or
 * unknown-schema remote data cannot replace the already valid local snapshot.
 * Called by the sport route only; no outbound third-party browser requests. */
export function pollSportRefresh(
  fetcher: typeof fetch = fetch,
): Promise<number> {
  if (checking) {
    // A visibility/interval request arriving during an earlier attempt is
    // not lost. Coalesce one follow-up check after the active attempt settles.
    if (!queuedCheck)
      queuedCheck = checking.then(() => {
        queuedCheck = null;
        return pollSportRefresh(fetcher);
      });
    return queuedCheck;
  }
  checking = (async () => {
    const opts = {
      cache: "no-store" as const,
      credentials: "omit" as const,
      signal: AbortSignal.timeout(5000),
    };
    let pendingRelease: string | null = null;
    try {
      const p = JSON.parse(
        new TextDecoder().decode(
          await maxResponse(
            await fetcher("/sport/refresh/active.json", opts),
            4096,
          ),
        ),
      );
      if (
        p.version !== 1 ||
        !digestPattern.test(p.manifestSHA256 ?? "") ||
        !releasePattern.test(p.release ?? "") ||
        p.source !==
          "https://api.github.com/repos/f1db/f1db/releases?per_page=30" ||
        !Number.isFinite(Date.parse(p.publishedUTC))
      )
        return generation;
      if (p.manifestSHA256 === activeDigest) {
        retainedNotice = "";
        return generation;
      }
      pendingRelease = p.release;
      const current = source(latest);
      if (current && Date.parse(p.publishedUTC) < Date.parse(current.published))
        return generation;
      const path = "/sport/refresh/releases/" + p.manifestSHA256 + "/";
      const raw = await maxResponse(
        await fetcher(path + "manifest.json", opts),
        128000,
      );
      const sha = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", raw)),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      if (sha !== p.manifestSHA256) throw Error("清单校验不符");
      const m = JSON.parse(new TextDecoder().decode(raw));
      if (!validRefreshManifest(m, p.release))
        throw Error("清单身份或许可不符");
      const newest = m.releases.find((x: any) => x.tag === "v" + p.release);
      if (newest?.published !== p.publishedUTC) throw Error("发行时刻不符");
      // A manifest is only a proposed version. Verify every changed or added
      // slice, the current-season core, and the data already requested by this
      // tab before exposing its metadata. Unchanged verified bytes are reusable
      // by exact hash; never merge two versions' different data.
      const staged = new Map<string, Snapshot<unknown>>();
      const required = () =>
        new Set(
          [
            "archive.json",
            m.latest + ".json",
            m.latest + "-sessions.json",
            ...Object.keys(m.files).filter(
              (f) => fileHash(manifest, f) !== fileHash(m, f),
            ),
            ...requested.keys(),
          ].filter((f) => Object.hasOwn(m.files, f)),
        );
      for (;;) {
        const pending = [...required()].filter((f) => !staged.has(f));
        if (!pending.length) break;
        // A page/route may change while the proposed version loads. Recompute
        // demand after each bounded batch before committing the whole version.
        for (let i = 0; i < pending.length; i += 4) {
          const verified = await Promise.all(
            pending.slice(i, i + 4).map(async (f) => {
              const previous = cache.get(f);
              if (
                previous?.payload &&
                previous.status === "available" &&
                fileHash(manifest, f) === fileHash(m, f) &&
                valid(f, previous.payload, m)
              )
                return [f, factsSnapshot(f, previous.payload, m)] as const;
              const response = await fetcher(path + f, {
                cache: "no-store",
                credentials: "omit",
                signal: AbortSignal.timeout(12000),
              });
              const value = await verifiedFacts(f, response, m);
              return [f, factsSnapshot(f, value, m)] as const;
            }),
          );
          for (const [file, value] of verified) staged.set(file, value);
        }
      }
      // Preserve any verified unchanged bytes acquired just before commit.
      for (const [f, previous] of cache)
        if (
          !staged.has(f) &&
          previous.payload &&
          previous.status === "available" &&
          fileHash(manifest, f) === fileHash(m, f) &&
          valid(f, previous.payload, m)
        )
          staged.set(f, factsSnapshot(f, previous.payload, m));

      manifest = m;
      assetBase = path;
      activeDigest = sha;
      generation++;
      seasons = Object.keys(manifest.seasons)
        .map(Number)
        .sort((a, b) => b - a);
      latest = manifest.latest;
      releases = manifest.releases;
      lastHistoricalSeason = manifest.lastHistoricalSeason;
      cache.clear();
      for (const [file, value] of staged) cache.set(file, value);
      throttled.clear();
      retainedNotice = "";
      return generation;
    } catch {
      // Do not advance metadata or clear currently visible verified data.
      // The pointer is not acknowledged, so the next poll retries it.
      if (pendingRelease || activeDigest)
        retainedNotice =
          (pendingRelease
            ? "新版本 v" + pendingRelease + " 尚未完整校验"
            : "更新检查暂不可用") +
          "；继续使用上一已核快照，来源版本保持不变。将在下次更新检查时重试。";
      return generation;
    }
  })().finally(() => {
    checking = null;
  });
  return checking;
}
export type LoadOptions = {
  signal?: AbortSignal;
  permitted?: (file: string) => boolean;
  fetcher?: typeof fetch;
  now?: () => number;
  force?: boolean;
};
type Manifest = typeof bundledManifest;
const fileHash = (m: Manifest, file: string) =>
  m.files[file as keyof typeof m.files];
function valid(file: string, value: any, m: Manifest = manifest) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (file === "archive.json")
    return (
      value.championEvidence === bundledManifest.championEvidence &&
      ["profiles", "seasons", "observedSeasons", "champions"].every(
        (k) => value[k] && typeof value[k] === "object",
      )
    );
  const y = Number(file.slice(0, 4));
  if (
    value.year !== y ||
    value.release !== m.seasons[String(y) as keyof typeof m.seasons]
  )
    return false;
  if (file.endsWith("-weather.json"))
    return (
      value.dataset === "global-historical-climatology-network-hourly" &&
      value.races &&
      typeof value.races === "object"
    );
  return file.endsWith("-sessions.json")
    ? value.detail && typeof value.detail === "object"
    : Array.isArray(value.races) &&
        Array.isArray(value.ds) &&
        Array.isArray(value.ts) &&
        Array.isArray(value.roster);
}
async function verifiedFacts(file: string, response: Response, m: Manifest) {
  if (!response.ok) throw Error(rejectReason(response.status));
  const raw = await maxResponse(response, 8_000_000);
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", raw)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== fileHash(m, file)) throw Error("切片校验不符");
  const json = JSON.parse(new TextDecoder().decode(raw));
  if (!valid(file, json, m)) throw Error("切片身份不符");
  return json;
}
function factsSnapshot<T>(file: string, json: any, m: Manifest): Snapshot<T> {
  return {
    status: "available",
    quality: json.year > m.lastHistoricalSeason ? "scheduled" : "confirmed",
    source:
      file === "archive.json" ? "F1DB · 双版索引" : "F1DB · v" + json.release,
    payload: json,
    warning: "",
  };
}
export async function readFacts<T>(
  file: string,
  opts: LoadOptions = {},
): Promise<Snapshot<T>> {
  const requestedGeneration = generation;
  const requestedManifest = manifest,
    requestedBase = assetBase;
  const allowed = () =>
    requestedGeneration === generation &&
    grantedFile(file) &&
    (!opts.permitted || opts.permitted(file));
  if (!allowed()) {
    cache.delete(file);
    throttled.delete(file);
    return unavailable("license_required", "不是已登记的公版数据切片");
  }
  if (opts.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const now = opts.now || Date.now;
  const blocked = throttled.get(file) as Snapshot<T> | undefined;
  if (blocked && (blocked.retryAt || 0) > now()) return blocked;
  if (blocked) throttled.delete(file);
  const prev = cache.get(file) as Snapshot<T> | undefined;
  let retryAt: number | undefined;
  if (prev && prev.quality !== "stale" && !opts.force) return prev;
  const controller = new AbortController();
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    controller.abort();
  };
  if (opts.signal?.aborted) cancel();
  opts.signal?.addEventListener("abort", cancel, { once: true });
  const t = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await (opts.fetcher || fetch)(requestedBase + file, {
      signal: controller.signal,
      credentials: "omit",
    });
    if (requestedGeneration !== generation)
      return unavailable("temporary_error", "快照已切换，请重新读取");
    if (!response.ok) {
      if (cancelled) throw new DOMException("Cancelled", "AbortError");
      if (
        response.status === 403 ||
        response.status === 401 ||
        response.status === 404
      ) {
        cache.delete(file);
        throttled.delete(file);
        return unavailable(
          response.status === 404 ? "not_covered" : "license_required",
          response.status === 404
            ? "已登记资料暂不可取得；不代表正式数据尚未公布"
            : rejectReason(response.status),
        );
      }
      if (response.status === 429) {
        const h = response.headers.get("Retry-After");
        const base = now();
        const at =
          h && /^\d+$/.test(h.trim())
            ? base + Number(h) * 1000
            : h
              ? Date.parse(h)
              : NaN;
        retryAt = Number.isFinite(at) ? Math.max(base, at) : base + 30000;
      }
      throw new Error(
        rejectReason(response.status) +
          (response.status === 429
            ? "；稍后再试：" + (response.headers.get("Retry-After") || "未指定")
            : ""),
      );
    }
    const json = await verifiedFacts(file, response, requestedManifest);
    if (cancelled) throw new DOMException("Cancelled", "AbortError");
    if (requestedGeneration !== generation)
      return unavailable("temporary_error", "快照已切换，请重新读取");
    if (!allowed()) {
      cache.delete(file);
      return unavailable("license_required", "来源授权已撤回");
    }
    const result = factsSnapshot<T>(file, json, requestedManifest);
    cache.set(file, result);
    throttled.delete(file);
    return result;
  } catch (e) {
    if (requestedGeneration !== generation)
      return unavailable("temporary_error", "快照已切换，请重新读取");
    if (cancelled) throw new DOMException("Cancelled", "AbortError");
    const msg =
      e instanceof TypeError
        ? "网络连接失败或响应不可读"
        : e instanceof SyntaxError
          ? "切片格式无效"
          : e instanceof Error
            ? e.message
            : "网络异常";
    if (!allowed()) {
      cache.delete(file);
      return unavailable("license_required", "来源未授权");
    }
    const failed: Snapshot<T> = prev
      ? {
          ...prev,
          quality: "stale",
          warning: msg + "；沿用同一切片的已核历史快照",
          retryAt,
        }
      : { ...unavailable<T>("temporary_error", msg), retryAt };
    if (prev) cache.set(file, failed);
    if (retryAt !== undefined) throttled.set(file, failed);
    return failed;
  } finally {
    clearTimeout(t);
    opts.signal?.removeEventListener("abort", cancel);
  }
}
export function bj(d: string | null, t: string | null) {
  if (!d) return "时间未公布";
  if (!t) return d + "（开赛时刻未公布）";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(d + "T" + t + ":00Z"));
}
export function ics(r: Race, y: number, kind: string) {
  const s = r.sessions.find((x) => x[0] === kind);
  if (!s?.[1] || !s[2]) return null;
  const utc = (s[1] + "T" + s[2] + "00Z").replace(/[-:]/g, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//F1Fans//观赛中心//ZH",
    "BEGIN:VEVENT",
    `UID:${y}-${r.round}-${kind}@f1fans.cn`,
    "DTSTAMP:20270101T124200Z",
    "DTSTART:" + utc,
    "SUMMARY:" + r.grandPrixId + " " + kind,
    "STATUS:TENTATIVE",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
export const sessionNames: Record<string, string> = {
  RACE: "正赛",
  SPRINT: "冲刺赛",
  SQ: "冲刺排位",
  QUALIFYING: "排位赛",
  FP1: "一练",
  FP2: "二练",
  FP3: "三练",
  FP4: "四练",
  Q1: "第一排位",
  Q2: "第二排位",
  PQ: "预排位",
  WU: "暖胎",
};
export const grandPrix: Record<string, string> = {
  china: "中国 · 上海",
  australia: "澳大利亚",
  japan: "日本",
  bahrain: "巴林",
  "saudi-arabia": "沙特阿拉伯",
  miami: "迈阿密",
  canada: "加拿大",
  monaco: "摩纳哥",
  spain: "西班牙",
  madrid: "马德里",
  austria: "奥地利",
  belgium: "比利时",
  hungary: "匈牙利",
  netherlands: "荷兰",
  italy: "意大利",
  azerbaijan: "阿塞拜疆",
  singapore: "新加坡",
  "united-states": "美国",
  "mexico-city": "墨西哥城",
  "sao-paulo": "圣保罗",
  "las-vegas": "拉斯维加斯",
  qatar: "卡塔尔",
  "abu-dhabi": "阿布扎比",
  "great-britain": "英国",
  "emilia-romagna": "艾米利亚-罗马涅",
  portugal: "葡萄牙",
  turkey: "土耳其",
  barcelona: "巴塞罗那",
};
export const zh: Record<string, string> = {
  "oscar-piastri": "皮亚斯特里",
  "max-verstappen": "维斯塔潘",
  "lando-norris": "诺里斯",
  "kimi-antonelli": "安东内利",
  "george-russell": "拉塞尔",
  "esteban-ocon": "奥康",
  "lewis-hamilton": "汉密尔顿",
  "charles-leclerc": "勒克莱尔",
  "pierre-gasly": "加斯利",
  "fernando-alonso": "阿隆索",
  "isack-hadjar": "哈贾尔",
  "alexander-albon": "阿尔本",
  "oliver-bearman": "比尔曼",
  "carlos-sainz-jr": "塞恩斯",
  "nico-hulkenberg": "霍肯伯格",
  "liam-lawson": "劳森",
  "lance-stroll": "斯特罗尔",
  "yuki-tsunoda": "角田裕毅",
  "gabriel-bortoleto": "博托莱托",
  "franco-colapinto": "科拉平托",
  "sergio-perez": "佩雷兹",
  "valtteri-bottas": "博塔斯",
  "red-bull": "红牛",
  mclaren: "迈凯伦",
  ferrari: "法拉利",
  mercedes: "梅赛德斯",
  haas: "哈斯",
  williams: "威廉姆斯",
  alpine: "阿尔派",
  "aston-martin": "阿斯顿·马丁",
  audi: "奥迪",
  cadillac: "凯迪拉克",
  "racing-bulls": "小红牛",
  shanghai: "上海国际赛车场",
  "yas-marina": "亚斯码头",
};
export const display = (
  id: any,
  profiles?: Profiles | null,
  kind = "drivers",
) =>
  id == null
    ? "—"
    : zh[id] ||
      profiles?.profiles[kind]?.[id] ||
      String(id)
        .split("-")
        .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
        .join(" ");
/** Same-origin immutable public slices only. Each consumer owns its cancellation;
 * abort the underlying request only after its final consumer has disconnected. */
export function createSharedFacts(loader: typeof readFacts = readFacts) {
  const running = new Map<
    string,
    { abort: AbortController; count: number; work: Promise<Snapshot<unknown>> }
  >();
  return function consume<T>(
    file: string,
    opts: { signal?: AbortSignal; force?: boolean } = {},
  ): Promise<Snapshot<T>> {
    const key =
      generation + "|" + file + "|" + (opts.force ? "refresh" : "read");
    if (opts.signal?.aborted)
      return Promise.reject(new DOMException("Cancelled", "AbortError"));
    let job = running.get(key);
    if (!job) {
      const abort = new AbortController();
      const task = {
        abort,
        count: 0,
        work: loader<unknown>(file, {
          signal: abort.signal,
          force: opts.force,
        }),
      };
      running.set(key, task);
      job = task;
      const clean = () => {
        if (running.get(key) === task) running.delete(key);
      };
      task.work.then(clean, clean);
    }
    const owned = job;
    owned.count++;
    return new Promise<Snapshot<T>>((resolve, reject) => {
      let done = false;
      const release = () => {
        if (done) return false;
        done = true;
        opts.signal?.removeEventListener("abort", cancel);
        owned.count--;
        return true;
      };
      const cancel = () => {
        if (!release()) return;
        if (owned.count === 0) {
          if (running.get(key) === owned) running.delete(key);
          owned.abort.abort();
        }
        reject(new DOMException("Cancelled", "AbortError"));
      };
      opts.signal?.addEventListener("abort", cancel, { once: true });
      owned.work.then(
        (v) => {
          if (release()) resolve(v as Snapshot<T>);
        },
        (e) => {
          if (release()) reject(e);
        },
      );
    });
  };
}
export const sharedFacts = createSharedFacts();

/** Preserve explicit race key, car number, shared-driving role and source grid evidence. */
export function raceClassifications(book: SessionBook): RaceClassification[] {
  const out: RaceClassification[] = [];
  for (const [round, detail] of Object.entries(book.detail)) {
    const grid = new Set(
      rows(detail.grid, "grid").map((r) =>
        JSON.stringify([r.driverId, r.constructorId, r.driverNumber]),
      ),
    );
    for (const r of rows(detail.results.RACE, "sessions")) {
      if (
        typeof r.driverId !== "string" ||
        typeof r.constructorId !== "string" ||
        typeof r.positionText !== "string"
      )
        throw Error("Incomplete classification identity");
      out.push({
        raceKey: book.year + "/" + round,
        driverId: r.driverId,
        constructorId: r.constructorId,
        driverNumber:
          typeof r.driverNumber === "string" && r.driverNumber
            ? r.driverNumber
            : null,
        positionText: r.positionText,
        polePosition:
          typeof r.polePosition === "boolean" ? r.polePosition : null,
        reasonRetired:
          typeof r.reasonRetired === "string" ? r.reasonRetired : null,
        laps: typeof r.laps === "number" ? r.laps : null,
        time: typeof r.time === "string" ? r.time : null,
        sharedCar: typeof r.sharedCar === "boolean" ? r.sharedCar : null,
        engineManufacturerId:
          typeof r.engineManufacturerId === "string"
            ? r.engineManufacturerId
            : null,
        initialGrid: grid.has(
          JSON.stringify([r.driverId, r.constructorId, r.driverNumber]),
        ),
      });
    }
  }
  return out;
}

export const winnerLabel = (r: Race) =>
  r.winners.length > 1
    ? "共同第1：" + r.winners.map((x) => display(x)).join(" / ")
    : r.winners.length === 1
      ? display(r.winners[0])
      : "尚未公布冠军";
