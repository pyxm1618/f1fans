import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const req = createRequire(path.resolve("package.json")),
  { chromium } = req("playwright-core"),
  { build } = req("esbuild"),
  dest = path.resolve(process.env.F1_A3_EVIDENCE || "/tmp/f1-a3-synthetic");
fs.mkdirSync(dest, { recursive: true });
const { normalize } = await import(
  path.resolve("tools/research/historical.mjs")
);
const { toFrames } = await import(path.resolve("tools/research/frames.mjs"));
const verifiedRaw = {
  session_key: 98765,
  date: "2000-01-01T00:00:20.123Z",
  overtaking_driver_number: 3,
  overtaken_driver_number: 63,
  position: 3,
};
const exchangeFrames = toFrames(
  "overtakes",
  98765,
  "synthetic-exchange/98765",
  normalize("overtakes", [verifiedRaw], 98765),
);
const fixture = `
import React from "react";import {createRoot} from "react-dom/client";import {Instrument} from "./sport/Instrument";import {PaceNotebook} from "./sport/PaceNotebook";import {bindFeed,paceSamples,publishedFeed} from "./sport/feed";import {cleanPace} from "./sport/analysis";
const key="synthetic-exchange/98765", base=Date.parse("2000-01-01T00:00:20.123Z"), raw={session_key:98765,date:"2000-01-01T00:00:20.123Z",overtaking_driver_number:3,overtaken_driver_number:63,position:3},exchange=${JSON.stringify(exchangeFrames)};
const pos=["3","63","81"].map((car,i)=>({session:key,stamp:base-1000,car,type:"position",values:{place:i+1,lap:1}}));const frames=[...pos,...exchange,{session:key,stamp:base,car:"",type:"weather",values:{airC:26}},{session:key,stamp:base,car:"",type:"control",values:{flag:"GREEN"}},{session:key,stamp:base,car:"3",type:"intervals",values:{ahead:3.25,leader:5}}];
for(const [car,lap,seconds] of [["3",1,81],["3",1,81],["3",1,81],["63",1,80],["63",2,81],["63",3,82],["7",1,88],["7",1,89],["7",2,90],["7",3,91],["7",0,84]]) frames.push({session:key,stamp:base+lap*1000,car,type:"lap",values:{lap,seconds,compound:"MEDIUM",age:lap,stint:1,flag:"GREEN",deleted:false,inPit:false,outPit:false,traffic:4}});
const grant={key,region:"CN",from:base-5000,expires:base+10000,scope:"isolated-test",reference:"A3-controlled"};const feed=bindFeed({key,asOf:base+3000,mode:"replay",source:"受控独审，不是直播",frames},key,grant,"isolated-test",base); if(!feed||publishedFeed(key))throw Error("grant control failed");
window.A3={raw,normalized:exchange,publicLocked:!publishedFeed(key),pace:paceSamples(feed,key).laps};createRoot(document.getElementById("root")).render(<><Instrument feed={feed}/><PaceNotebook session={key} {...paceSamples(feed,key)}/></>);
`;
const js = (
  await build({
    stdin: { contents: fixture, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
  })
).outputFiles[0].text;
const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    locale: "zh-CN",
  });
  await p.route("**/*", (x) => x.abort());
  await p.setContent('<meta charset="utf-8"><div id="root"></div>');
  await p.addScriptTag({ content: js });
  const slider = p.getByRole("slider");
  await slider.waitFor();
  const log = p.getByRole("region", { name: "事件日志" }).locator("tbody");
  const control = {
    descriptor: "Original synthetic records. Driver81 was not a party.",
    ...(await p.evaluate(() => window.A3)),
  };
  await p.getByLabel("事件类别").selectOption("exchange");
  control.before = await log.innerText();
  await slider.focus();
  await p.keyboard.press("End");
  await p.waitForTimeout(70);
  control.views = {};
  for (const car of ["", "3", "63", "81"]) {
    await p.getByLabel("选择车辆").selectOption(car);
    control.views[car || "all"] = await log.innerText();
  }
  await p.getByLabel("事件类别").selectOption("weather");
  control.globalWeather = await log.innerText();
  await p.getByLabel("事件类别").selectOption("control");
  control.globalFlag = await log.innerText();
  await p.getByLabel("选择车辆").selectOption("3");
  await p.getByLabel("事件类别").selectOption("intervals");
  control.trueInterval = await log.innerText();
  await p.getByLabel("车手 A").selectOption("3");
  await p.getByLabel("车手 B").selectOption("63");
  control.paceDOM = await p.locator("dl").innerText();
  await p
    .locator("dl")
    .screenshot({ path: path.join(dest, "pace-distinct.png") });
  await p.getByLabel("车手 A").selectOption("7");
  control.conflictDOM = await p.locator("dl").innerText();
  await p
    .locator("dl")
    .screenshot({ path: path.join(dest, "pace-conflict.png") });
  await p.getByLabel("选择车辆").selectOption("81");
  await p.getByLabel("事件类别").selectOption("exchange");
  await p
    .getByRole("region", { name: "事件日志" })
    .screenshot({ path: path.join(dest, "car81-exchange.png") });
  assert(control.publicLocked);
  assert.equal(control.before, "");
  for (const car of ["all", "3", "63"]) {
    assert.match(control.views[car], /位置交换方车号 3/);
    assert.match(control.views[car], /被换位方车号 63/);
    assert(!control.views[car].includes("前车差"));
  }
  assert.equal(control.views["81"], "");
  assert.match(control.globalWeather, /26/);
  assert.match(control.globalFlag, /GREEN/);
  assert.match(control.trueInterval, /前车差 3.25/);
  assert.match(control.paceDOM, /3 · 1 个可比圈[\s\S]*?中位圈时：样本不足/);
  assert.match(control.paceDOM, /相同回执去重 2 条/);
  assert.match(control.paceDOM, /63 · 3 个可比圈[\s\S]*?中位圈时：81.000 秒/);
  assert.match(control.conflictDOM, /7 · 2 个可比圈/);
  assert.match(control.conflictDOM, /1 圈记录冲突/);
  assert.match(control.conflictDOM, /1 条圈身份不明/);
  fs.writeFileSync(
    path.join(dest, "fresh-controls.json"),
    JSON.stringify(control, null, 2),
  );
  console.log(
    JSON.stringify({
      views: control.views,
      before: control.before,
      globalWeather: control.globalWeather,
      paceDOM: control.paceDOM,
      conflictDOM: control.conflictDOM,
      globalFlag: control.globalFlag,
      trueInterval: control.trueInterval,
      publicLocked: control.publicLocked,
    }),
  );
} finally {
  await b.close();
}
