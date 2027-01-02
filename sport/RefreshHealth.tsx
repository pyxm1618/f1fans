import React, { useEffect, useState } from "react";
import { activeRefreshDigest } from "./data";
type Status = {
  checkedUTC: string;
  state: "available" | "temporary_error";
  release: string | null;
  manifestSHA256?: string;
  reasonCode?: "incomplete_publication";
};
type Worker = {
  checkedUTC: string;
  releaseOK: boolean;
  forecastOK: boolean;
  observationRefreshOK?: boolean | null;
  observationCheckedUTC?: string | null;
  forecastSessions?: number | null;
};
async function localJSON(path: string, signal: AbortSignal) {
  const res = await fetch(path, {
    signal,
    cache: "no-store",
    credentials: "omit",
  });
  if (!res.ok) throw Error("No status");
  const text = await res.text();
  if (text.length > 8192) throw Error("Oversized status");
  return JSON.parse(text);
}
function checked(value: unknown) {
  if (typeof value !== "string") return null;
  const n = Date.parse(value);
  return Number.isFinite(n) && n <= Date.now() + 60000 ? n : null;
}
const label = (n: number) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(n) + " 北京时间";
export function RefreshHealth() {
  const [status, setStatus] = useState<Status | null>(null);
  const [worker, setWorker] = useState<Worker | null>(null);
  useEffect(() => {
    let live = true;
    let controller: AbortController | null = null;
    const update = () => {
      controller?.abort();
      const ac = new AbortController();
      controller = ac;
      const timer = setTimeout(() => ac.abort(), 8000);
      Promise.allSettled([
        localJSON("/sport/refresh/release-status.json", ac.signal),
        localJSON("/sport/refresh/worker-status.json", ac.signal),
      ])
        .then(([s, w]) => {
          if (!live || controller !== ac) return;
          const v = s.status === "fulfilled" ? s.value : null;
          setStatus(
            v &&
              checked(v.checkedUTC) !== null &&
              ["available", "temporary_error"].includes(v.state) &&
              (typeof v.release === "string" || v.release === null)
              ? v
              : null,
          );
          const m = w.status === "fulfilled" ? w.value : null;
          setWorker(
            m &&
              checked(m.checkedUTC) !== null &&
              typeof m.releaseOK === "boolean" &&
              typeof m.forecastOK === "boolean"
              ? m
              : null,
          );
        })
        .finally(() => clearTimeout(timer));
    };
    update();
    const timer = setInterval(update, 300000);
    document.addEventListener("visibilitychange", update);
    return () => {
      live = false;
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const last = status ? checked(status.checkedUTC) : null;
  const workTime = worker ? checked(worker.checkedUTC) : null;
  const obsTime = worker ? checked(worker.observationCheckedUTC) : null;
  const active = activeRefreshDigest();
  return (
    <section id="source-refresh-health">
      <h2>更新检查与缓存状态</h2>
      <p>
        {active
          ? "当前正在读取同源版本化缓存。"
          : "当前使用内置已核快照，未确认接入运行中的刷新缓存。"}
        赛果及积分仅在来源发布后更新，而非直播计时。
      </p>
      {last !== null && status ? (
        <p>
          上次 F1DB 发行检查：{label(last)} ·{" "}
          {status.state === "temporary_error" &&
          status.reasonCode === "incomplete_publication"
            ? "新发行缺少此前已公布的赛站或会话分类，保留上一已核版本，待来源核对" +
              (Date.now() - last > 1800000
                ? "；检查记录已超过30分钟，更新状态待确认"
                : "")
            : Date.now() - last > 1800000
              ? "检查记录已超过30分钟，更新状态待确认"
              : status.state === "temporary_error"
                ? "来源暂时不可用，保留上一已核版本"
                : active && status.manifestSHA256 === active
                  ? "该缓存已核实"
                  : "发行检查成功，当前页面未确认该缓存"}
          {status.release && " · " + status.release}
        </p>
      ) : (
        <p>未取得发行检查回执，不表示上游已更新或线上定时任务正在运行。</p>
      )}
      {worker && workTime !== null ? (
        <p>
          刷新任务最后运行：{label(workTime)} ·{" "}
          {Date.now() - workTime > 1800000
            ? "回执已过期"
            : worker.forecastOK
              ? "预报检查执行完成（窗口内有效会话：" +
                (Number.isInteger(worker.forecastSessions) &&
                (worker.forecastSessions ?? -1) >= 0
                  ? worker.forecastSessions
                  : "未确认") +
                "）"
              : "预报检查暂时失败"}
        </p>
      ) : (
        <p>未确认自动任务最近运行；没有有效预报时不显示数值。</p>
      )}
      {worker &&
      obsTime !== null &&
      typeof worker.observationRefreshOK === "boolean" ? (
        <p>
          测站观测上次回查：{label(obsTime)} ·{" "}
          {worker.observationRefreshOK
            ? "按计划完成回查（不表示所有字段都有观测）"
            : "回查有缺损或失败，保留已核实的原观测证据，等待下一轮补采"}
          {Date.now() - obsTime > 13 * 3600000 ? "；观测回查记录已过期" : ""}
        </p>
      ) : (
        <p>未取得独立测站观测回查回执。</p>
      )}
    </section>
  );
}
