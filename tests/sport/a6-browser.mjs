import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const req = createRequire(path.resolve("package.json"));
const { chromium } = req("playwright-core"),
  { build } = req("esbuild");
const output = path.resolve(process.env.F1_A6_EVIDENCE || "/tmp/f1-a6-check");
await fs.mkdir(output, { recursive: true });
const source = `
import React from "react";import{createRoot}from"react-dom/client";import{flushSync}from"react-dom";
import{Instrument}from"./sport/Instrument";import{bindFeed,publishedFeed}from"./sport/feed";
const key="isolated/a6/session",base=Date.UTC(2000,0,1,13);
const f=(t,type,values,car="44")=>({session:key,stamp:base+t,type,car,values});
const history=[f(0,"position",{place:8,lap:1}),f(0,"position",{place:6,lap:1},"63"),
 f(5000,"position",{place:4,lap:2}),f(5000,"intervals",{ahead:2.5,leader:9}),
 f(10000,"position",{place:1,lap:3}),f(10000,"intervals",{ahead:0,leader:0})];
const grant={key,region:"CN",from:base-1,expires:base+30000,scope:"isolated-test",reference:"synthetic-a6"};
const root=createRoot(document.getElementById("root"));
window.present=(mode,stage)=>{
 const dt=[0,5000,10000,15000,16000][stage];
 const asOf=base+dt;
 const frames=stage===4?[]:history.filter(r=>r.stamp<=asOf);
 const raw={key,mode,source:"原创受控时钟",asOf,frames};
 const feed=bindFeed(raw,key,grant,"isolated-test",asOf);
 if(!feed||publishedFeed(key,asOf)||bindFeed(raw,key,grant,"licensed-public",asOf))throw Error("Grant regression");
 flushSync(()=>root.render(<Instrument feed={feed}/>));
};
window.grants=()=>{
 const now=base+10000,raw={key,mode:"live",source:"synthetic",asOf:now,frames:history};
 return {
  notGranted:!bindFeed(raw,key,null,"isolated-test",now),
  expired:!bindFeed(raw,key,{...grant,expires:now},"isolated-test",now),
  wrongSession:!bindFeed({...raw,key:"other"},key,grant,"isolated-test",now),
  futureFrame:!bindFeed({...raw,asOf:base+5000},key,grant,"isolated-test",now),
  futureLiveCutoff:!bindFeed({...raw,asOf:now+1000},key,grant,"isolated-test",now),
  noPublic:!publishedFeed(key,now)&&!bindFeed(raw,key,grant,"licensed-public",now),
 };
};
window.present("live",0);
`;
const js = (
  await build({
    stdin: { contents: source, loader: "tsx", resolveDir: process.cwd() },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  })
).outputFiles[0].text;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const record = {
  scope: "original synthetic grant only; no real service",
  states: {},
};
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "zh-CN",
  });
  await page.route("**/*", (r) => r.abort());
  await page.setContent('<meta charset="utf-8"><div id="root"></div>');
  await page.addScriptTag({ content: js });
  const tower = page.getByRole("region", { name: "计时塔" }),
    logs = page.getByRole("region", { name: "事件日志" });
  const vehicle = page.getByLabel("选择车辆"),
    category = page.getByLabel("事件类别");
  await vehicle.selectOption("44");
  await category.selectOption("position");
  const state = async (name, screenshot = false) => {
    const rows = await tower.locator("tbody tr").all();
    const heads = await tower.locator("th").allTextContents();
    const data = await Promise.all(
      rows.map(async (r) =>
        Object.fromEntries(
          (await r.locator("td").allTextContents()).map((v, i) => [
            heads[i],
            v,
          ]),
        ),
      ),
    );
    const s = {
      data,
      text: await page.locator("#root").innerText(),
      log: await logs.innerText(),
      slider: await page.getByLabel("回放时间").count(),
      car: await vehicle.inputValue(),
      category: await category.inputValue(),
    };
    record.states[name] = s;
    if (screenshot)
      await page.screenshot({
        path: output + "/" + name + ".png",
        fullPage: true,
      });
    return s;
  };
  const present = async (mode, stage) =>
    page.evaluate(([m, s]) => window.present(m, s), [mode, stage]);
  await state("live0", true);
  await present("live", 1);
  await state("live1", true);
  await present("live", 2);
  await state("live2", true);
  await present("live", 3);
  await state("liveCutoff", true);
  await page.waitForTimeout(500);
  await state("liveIdle");
  await present("live", 4);
  await state("emptyLive", true);
  await present("replay", 4);
  await page.waitForTimeout(50);
  await state("emptyReplay", true);
  await present("replay", 2);
  await page.waitForTimeout(50);
  await vehicle.selectOption("44");
  await category.selectOption("position");
  await state("replayStart");
  const slider = page.getByLabel("回放时间");
  await slider.focus();
  await slider.press("End");
  await state("replayEnd", true);
  await slider.press("Home");
  await state("replayBack");
  await slider.press("End");
  await present("live", 1);
  await page.waitForTimeout(50);
  await vehicle.selectOption("44");
  await category.selectOption("position");
  await state("switchLive");
  await present("replay", 2);
  await page.waitForTimeout(50);
  await vehicle.selectOption("44");
  await category.selectOption("position");
  await state("switchReplay");
  record.grants = await page.evaluate(() => window.grants());
  const s = record.states,
    position = (name) => s[name].data.find((r) => r["车辆"] === "44")?.["名次"];
  assert.deepEqual(
    ["live0", "live1", "live2", "liveCutoff", "liveIdle"].map(position),
    ["8", "4", "1", "1", "1"],
  );
  for (const [name, ts] of [
    ["live0", "13:00:00"],
    ["live1", "13:00:05"],
    ["live2", "13:00:10"],
    ["liveCutoff", "13:00:15"],
    ["liveIdle", "13:00:15"],
  ]) {
    assert(
      s[name].text.includes("2000-01-01T" + ts + ".000Z"),
      name + " snapshot cutoff",
    );
    assert.equal(s[name].slider, 0, name + " not a replay");
    assert.equal(s[name].car, "44");
    assert.equal(s[name].category, "position");
  }
  assert.equal(s.liveCutoff.text, s.liveIdle.text);
  for (const name of ["emptyLive", "emptyReplay"]) {
    assert(!s[name].text.includes("1970"));
    assert.match(s[name].text, /暂无可验证观测时刻/);
    assert.equal(s[name].data.length, 0);
  }
  assert.deepEqual(
    [
      "replayStart",
      "replayEnd",
      "replayBack",
      "switchLive",
      "switchReplay",
    ].map(position),
    ["8", "1", "8", "4", "8"],
  );
  assert(!s.replayStart.log.includes("13:00:10.000Z"));
  assert(s.replayEnd.log.includes("13:00:10.000Z"));
  assert(!s.replayBack.log.includes("13:00:10.000Z"));
  assert(Object.values(record.grants).every(Boolean));
} finally {
  await browser.close();
  await fs.writeFile(output + "/states.json", JSON.stringify(record, null, 2));
  console.log(
    JSON.stringify({
      positions: Object.fromEntries(
        Object.entries(record.states).map(([k, s]) => [
          k,
          s.data.find((r) => r["车辆"] === "44")?.["名次"] ?? null,
        ]),
      ),
      grants: record.grants,
    }),
  );
}
