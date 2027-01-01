import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
const req = createRequire(path.resolve("package.json"));
const { chromium } = req("playwright-core"),
  { build } = req("esbuild");
const out = path.resolve(process.env.F1_A4_EVIDENCE || "/tmp/f1-a4-actual");
await fs.mkdir(out, { recursive: true });
const source = `
import React from "react";import {createRoot} from "react-dom/client";
import {Instrument} from "./sport/Instrument";import {bindFeed,publishedFeed} from "./sport/feed";
const key="isolated-a4-browser",base=Date.UTC(2000,0,1);
const fr=(at,type,values,car="44")=>({session:key,stamp:base+at,car,type,values});
const lap=(at,n,car="44")=>fr(at,"lap",{lap:n,seconds:80+n},car);
const pit=(at,n,laneSec,car="44")=>fr(at,"pit",{lap:n,laneSec,stationarySec:2},car);
const s1=fr(2000,"stint",{compound:"SOFT",startLap:1,endLap:2,ageAtStart:3});
const s2=fr(4000,"stint",{compound:"MEDIUM",startLap:3,endLap:4,ageAtStart:0});
const frames=[
 fr(0,"position",{place:1,lap:1}),lap(1000,1),lap(2000,2),lap(2000,2),
 s1,s1,pit(2000,2,20),pit(2000,2,20),lap(3000,3),lap(4000,4),
 pit(4000,4,21),s2,fr(4000,"position",{place:1,lap:4}),
 fr(0,"position",{place:2,lap:1},"63"),lap(1500,1,"63"),lap(2500,2,"63"),pit(2500,2,22,"63"),
 fr(0,"position",{place:3,lap:1},"81"),lap(800,1,"81"),
 lap(1800,2,"81"),lap(1900,2,"81"),fr(2800,"lap",{lap:3,seconds:null},"81"),
];
const coverage={session:key,car:"44",fromSessionStart:true,start:base,through:base+4000};
const grant={key,region:"CN",from:base-1,expires:base+5000,scope:"isolated-test",reference:"synthetic"};
const root=createRoot(document.getElementById("root"));
window.renderCase=(mode)=>{
 const rows=mode==="overlap"?[...frames,fr(3800,"stint",{compound:"HARD",startLap:2,endLap:4,ageAtStart:2})]
 :mode==="missing-age"?frames.map(f=>f===s2?{...s2,values:{...s2.values,ageAtStart:null}}:f)
 :mode==="ambiguous-pit"?[...frames,pit(3999,4,21)]
 :frames;
 const raw={key,mode:"replay",frames:rows,source:"原创隔离四圈双停",asOf:base+4000,pitCoverage:
 mode==="partial"?[]:mode==="truncated"?[{...coverage,through:base+2000}]:[coverage]};
 const feed=bindFeed(raw,key,grant,"isolated-test",base+4000);
 if(!feed||publishedFeed(key,base+4000)||bindFeed(raw,key,grant,"licensed-public",base+4000))throw Error("Rights boundary");
 root.render(<Instrument key={mode} feed={feed}/>);
};
window.renderCase("full");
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
  scope: "original synthetic local replay, no external calls",
  cases: {},
};
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "zh-CN",
  });
  await page.route("**/*", (r) => r.abort());
  await page.setContent('<meta charset="utf-8"><div id="root"></div>');
  await page.addScriptTag({ content: js });
  const car = page.getByLabel("选择车辆"),
    circle = page.getByLabel("回放圈", { exact: true }),
    slider = page.getByLabel("回放时间"),
    tower = page.getByRole("region", { name: "计时塔" }),
    log = page.getByRole("region", { name: "事件日志" });
  await car.waitFor();
  assert.equal(await circle.isDisabled(), true);
  await car.selectOption("44");
  const state = async () => {
    const headers = await tower.locator("th").allTextContents();
    const values = await tower
      .locator("tbody tr")
      .first()
      .locator("td")
      .allTextContents();
    return {
      clock: Number(await slider.inputValue()),
      circle: await circle.inputValue(),
      fields: Object.fromEntries(headers.map((h, i) => [h, values[i]])),
      log: await log.innerText(),
    };
  };
  const check = async (name, offset, age, pits, tyre) => {
    const s = await state();
    assert.equal(s.clock, offset, name + " clock");
    assert.equal(s.fields["胎龄（圈）"], age, name + " age");
    assert.equal(s.fields["进站次数"], pits, name + " pits");
    assert.equal(s.fields["观测圈胎种"], tyre, name + " tyre");
    record.cases[name] = s;
    return s;
  };
  assert.deepEqual(
    await circle
      .locator("option")
      .evaluateAll((opts) => opts.map((o) => o.value)),
    ["", "1", "2", "3", "4"],
  );
  await check("start", 0, "未知", "0", "未知");
  await circle.selectOption("2");
  const two = await check("lap2", 2000, "4", "1", "SOFT");
  assert.match(two.log, /车道秒数 20/);
  assert.doesNotMatch(two.log, /车道秒数 21|MEDIUM|84/);
  await page.screenshot({ path: out + "/lap2.png", fullPage: true });
  await circle.selectOption("4");
  const four = await check("lap4", 4000, "1", "2", "MEDIUM");
  assert.match(four.log, /车道秒数 21/);
  assert.match(four.fields["最近完赛圈 / 圈时"], /84\.000/);
  await page.screenshot({ path: out + "/lap4.png", fullPage: true });
  await circle.selectOption("2");
  assert.deepEqual(await state(), two);
  await circle.selectOption("3");
  const three = await check("lap3-uncovered", 3000, "未知", "1", "未知");
  assert.doesNotMatch(three.log, /MEDIUM|车道秒数 21/);
  await slider.focus();
  await slider.press("End");
  assert.deepEqual(await state(), four);
  await slider.press("Home");
  await check("drag-back", 0, "未知", "0", "未知");
  await circle.selectOption("2");
  await page.getByLabel("倍速").selectOption("2");
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await page.waitForFunction(
    () => Number(document.querySelector("input[type=range]").value) > 2000,
  );
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  const paused = Number(await slider.inputValue());
  assert(paused >= 2500 && paused <= 4000);
  await page.waitForTimeout(350);
  assert.equal(Number(await slider.inputValue()), paused);
  await circle.selectOption("2");
  assert.deepEqual(await state(), two);
  await page.getByLabel("事件类别").selectOption("position");
  assert.deepEqual((await state()).fields, two.fields);
  await page.getByLabel("事件类别").selectOption("all");
  await car.selectOption("63");
  assert.deepEqual(
    await circle
      .locator("option")
      .evaluateAll((opts) => opts.map((o) => o.value)),
    ["", "1", "2"],
  );
  await circle.selectOption("2");
  await check("other-car", 2500, "未知", "已观测 1 次；累计未知", "未知");
  assert.doesNotMatch((await state()).log, /车道秒数 20|车道秒数 21/);
  await car.selectOption("81");
  assert.deepEqual(
    await circle
      .locator("option")
      .evaluateAll((opts) => opts.map((o) => o.value)),
    ["", "1"],
  );
  await circle.selectOption("1");
  await check("ambiguous-circles", 800, "未知", "累计未知", "未知");
  await car.selectOption("44");
  for (const [mode, age, pits, tyre] of [
    ["partial", "1", "已观测 2 次；累计未知", "MEDIUM"],
    ["truncated", "1", "已观测 2 次；累计未知", "MEDIUM"],
    ["overlap", "未知", "2", "未知"],
    ["missing-age", "未知", "2", "MEDIUM"],
    ["ambiguous-pit", "1", "累计未知", "MEDIUM"],
  ]) {
    await page.evaluate((m) => window.renderCase(m), mode);
    await car.waitFor();
    await car.selectOption("44");
    await circle.selectOption("4");
    await check(mode, 4000, age, pits, tyre);
    await page.screenshot({ path: out + "/" + mode + ".png", fullPage: true });
  }
  record.playback = {
    speed: 2,
    paused,
    seekBack: true,
    filterIndependent: true,
  };
} finally {
  await browser.close();
  await fs.writeFile(out + "/controls.json", JSON.stringify(record, null, 2));
  console.log(
    JSON.stringify({
      cases: Object.keys(record.cases),
      playback: record.playback,
    }),
  );
}
