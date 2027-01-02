import type { RaceClassification } from "./analysis";
import manifest from "../public/sport/v1/manifest.json";
export const seasons = Object.keys(manifest.seasons)
  .map(Number)
  .sort((a, b) => b - a);
export const latest = manifest.latest,
  releases = manifest.releases,
  columns = manifest.columns;
export const lastHistoricalSeason = Math.max(
  ...seasons.filter((y) => !String(tag(y)).includes("beta")),
);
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
const throttled = new Map<string, Snapshot<unknown>>();
export type LoadOptions = {
  signal?: AbortSignal;
  permitted?: (file: string) => boolean;
  fetcher?: typeof fetch;
  now?: () => number;
  force?: boolean;
};
function valid(file: string, value: any) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (file === "archive.json")
    return ["profiles", "seasons", "observedSeasons", "champions"].every(
      (k) => value[k] && typeof value[k] === "object",
    );
  const y = Number(file.slice(0, 4));
  if (value.year !== y || value.release !== tag(y)) return false;
  return file.endsWith("-sessions.json")
    ? value.detail && typeof value.detail === "object"
    : Array.isArray(value.races) &&
        Array.isArray(value.ds) &&
        Array.isArray(value.ts) &&
        Array.isArray(value.roster);
}
export async function readFacts<T>(
  file: string,
  opts: LoadOptions = {},
): Promise<Snapshot<T>> {
  const allowed = () =>
    grantedFile(file) && (!opts.permitted || opts.permitted(file));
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
  if (prev && !opts.force) return prev;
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
    const response = await (opts.fetcher || fetch)("/sport/v1/" + file, {
      signal: controller.signal,
      credentials: "omit",
    });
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
          rejectReason(response.status),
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
    const data = await response.arrayBuffer();
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    if (digest !== manifest.files[file as keyof typeof manifest.files])
      throw new Error("切片校验不符");
    const json = JSON.parse(new TextDecoder().decode(data));
    if (!valid(file, json)) throw new Error("切片身份不符");
    if (cancelled) throw new DOMException("Cancelled", "AbortError");
    if (!allowed()) {
      cache.delete(file);
      return unavailable("license_required", "来源授权已撤回");
    }
    const result: Snapshot<T> = {
      status: "available",
      quality: json.year === latest ? "scheduled" : "confirmed",
      source:
        file === "archive.json" ? "F1DB · 双版索引" : "F1DB · v" + json.release,
      payload: json,
      warning: "",
    };
    cache.set(file, result);
    throttled.delete(file);
    return result;
  } catch (e) {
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
    const key = file + "|" + (opts.force ? "refresh" : "read");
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
