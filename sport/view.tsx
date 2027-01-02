import React, { useEffect, useState, useContext, useRef } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import {
  sharedFacts,
  refreshGeneration,
  refreshNotice,
  peekFacts,
  retainFactDemand,
  season,
  seasons,
  source,
  latest,
  lastHistoricalSeason,
  activeRefreshDigest,
  grandPrix,
  type Snapshot,
  type Race,
} from "./data";
import { sportNavigationHref } from "./navigation";
export const raceName = (r: Race) =>
  grandPrix[r.grandPrixId] || r.grandPrixId.replaceAll("-", " ");
export const FactsRefreshTick = React.createContext(0);
export function useFacts<T>(file: string | null) {
  const attempt = useContext(FactsRefreshTick);
  const revision = refreshGeneration();
  const [data, set] = useState<{
    file: string;
    revision: number;
    snap: Snapshot<T>;
  } | null>(null);
  const [counter, retry] = useState(0);
  const lastRetry = useRef(0);
  useEffect(() => (file ? retainFactDemand(file) : undefined), [file]);
  useEffect(() => {
    if (!file) return;
    let live = true;
    const ac = new AbortController();
    const manual = counter !== lastRetry.current;
    lastRetry.current = counter;
    sharedFacts<T>(file, {
      signal: ac.signal,
      force: manual || peekFacts(file)?.quality === "stale",
    })
      .then((snap) => {
        if (live) set({ file, revision, snap });
      })
      .catch((e) => {
        if (live)
          set({
            file,
            revision,
            snap: {
              status: "temporary_error",
              quality: "partial",
              payload: null,
              source: "",
              warning: String(e),
            },
          });
      });
    return () => {
      live = false;
      ac.abort();
    };
  }, [file, counter, attempt, revision]);
  return {
    snap:
      (data?.file === file && data.revision === revision ? data.snap : null) ??
      (file ? (peekFacts<T>(file) ?? null) : null),
    retry: () => retry((x) => x + 1),
  };
}
export function useQuery(defaultYear = latest) {
  const [p, set] = useSearchParams();
  function patch(
    obj: Record<string, string | null>,
    options?: { replace?: boolean },
  ) {
    const n = new URLSearchParams(p);
    Object.entries(obj).forEach(([k, v]) =>
      v === null ? n.delete(k) : n.set(k, v),
    );
    set(n, options);
  }
  return { p, patch, year: season(p.get("season"), defaultYear) };
}
export const href = (y: number, r: number, phase = "overview", s = "RACE") =>
  "/race-center/" +
  y +
  "/" +
  r +
  "?phase=" +
  phase +
  "&session=" +
  encodeURIComponent(s);
export function SeasonPick({
  year,
  set,
}: {
  year: number | null;
  set: (s: string) => void;
}) {
  return (
    <label>
      赛季{" "}
      <select
        aria-label="赛季"
        value={year ?? ""}
        onChange={(e) => set(e.target.value)}
      >
        {year == null && <option value="">无此赛季</option>}
        {seasons.map((y) => (
          <option key={y} value={y}>
            {y}
            {y > lastHistoricalSeason ? " · 预定" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Source({ y }: { y: number }) {
  const s = source(y);
  return s ? (
    <footer>
      <a href={s.url} rel="noreferrer" target="_blank">
        F1DB {s.tag}
      </a>{" "}
      · {s.published.slice(0, 10)} 发布 ·{" "}
      {s.tag.includes("-beta")
        ? "预发布赛历，不是成绩"
        : y > lastHistoricalSeason
          ? "新赛季已发布资料，尚无正式正赛"
          : "历史快照"}{" "}
      · {activeRefreshDigest() ? "自动更新快照 · " : "内置已核快照 · "}
      <Link to={"/data-sources?season=" + y}>署名、时间与覆盖说明</Link>
    </footer>
  ) : null;
}
export function Load({
  state,
}: {
  state: { snap: Snapshot<unknown> | null; retry: () => void };
}) {
  const retryAt = state.snap?.retryAt;
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    setClock(Date.now());
    if (!retryAt) return;
    const t = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(t);
  }, [retryAt]);
  const remaining = retryAt
    ? Math.max(0, Math.ceil((retryAt - clock) / 1000))
    : 0;
  return (
    <p role="status">
      {state.snap ? state.snap.warning : "正在读取同源赛季资料…"}{" "}
      {state.snap && (
        <button disabled={remaining > 0} onClick={state.retry}>
          重新读取
        </button>
      )}
      {remaining > 0 && <span>（按来源要求等待 {remaining} 秒后可重试）</span>}
    </p>
  );
}
export function Table({
  heads,
  records,
  caption,
}: {
  heads: string[];
  records: React.ReactNode[][];
  caption: string;
}) {
  return (
    <div className="sp-scroll" tabIndex={0} aria-label={caption}>
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {heads.map((h) => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Hero({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="sp-hero">
      <div className="sp-kicker">{eyebrow}</div>
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}
export function Frame({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  return (
    <main className="sport">
      <nav className="sp-sub" aria-label="观赛导航">
        {[
          ["观赛中心", "/race-center"],
          ["赛历", "/schedule"],
          ["积分", "/standings"],
          ["资料", "/archive"],
          ["分析", "/analysis"],
          ["数据说明", "/data-sources"],
        ].map(([t, p]) => (
          <Link key={p} to={sportNavigationHref(p, location)}>
            {t}
          </Link>
        ))}
      </nav>
      {refreshNotice() && (
        <p role="status" id="sport-refresh-client-warning">
          {refreshNotice()}
        </p>
      )}
      {children}
    </main>
  );
}
