import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useSEO } from "../utils/seo";
import { Center, Weekend } from "./Center";
import { Standings, Archive, Sources } from "./Directory";
import { Lab } from "./Lab";
import { pollSportRefresh, refreshGeneration } from "./data";
import { FactsRefreshTick } from "./view";
export function SportPage({
  view,
}: {
  view:
    | "race-center"
    | "weekend"
    | "schedule"
    | "standings"
    | "archive"
    | "analysis"
    | "data-sources";
}) {
  const { pathname } = useLocation();
  const [revision, setRevision] = useState(refreshGeneration);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let mounted = true;
    const refresh = () =>
      pollSportRefresh().then((v) => {
        if (mounted) {
          setRevision(v);
          setAttempt((x) => x + 1);
        }
      });
    refresh();
    const timer = setInterval(refresh, 5 * 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      mounted = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useSEO(view === "weekend" ? "race-center" : view);
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (link) link.href = "https://f1fans.cn" + pathname;
    const og = document.querySelector('meta[property="og:url"]');
    og?.setAttribute("content", "https://f1fans.cn" + pathname);
  }, [pathname, view]);
  return (
    <FactsRefreshTick.Provider value={attempt}>
      {view === "race-center" ? (
        <Center key={revision} />
      ) : view === "schedule" ? (
        <Center key={revision} schedule />
      ) : view === "weekend" ? (
        <Weekend key={revision} />
      ) : view === "standings" ? (
        <Standings key={revision} />
      ) : view === "archive" ? (
        <Archive key={revision} />
      ) : view === "analysis" ? (
        <Lab key={revision} />
      ) : (
        <Sources key={revision} />
      )}
    </FactsRefreshTick.Provider>
  );
}
