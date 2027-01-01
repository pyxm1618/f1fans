import React, { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useSEO } from "../utils/seo";
import { Center, Weekend } from "./Center";
import { Standings, Archive, Sources } from "./Directory";
import { Lab } from "./Lab";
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
  useSEO(view === "weekend" ? "race-center" : view);
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (link) link.href = "https://f1fans.cn" + pathname;
    const og = document.querySelector('meta[property="og:url"]');
    og?.setAttribute("content", "https://f1fans.cn" + pathname);
  }, [pathname, view]);
  return view === "race-center" ? (
    <Center />
  ) : view === "schedule" ? (
    <Center schedule />
  ) : view === "weekend" ? (
    <Weekend />
  ) : view === "standings" ? (
    <Standings />
  ) : view === "archive" ? (
    <Archive />
  ) : view === "analysis" ? (
    <Lab />
  ) : (
    <Sources />
  );
}
