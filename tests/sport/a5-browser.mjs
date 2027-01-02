import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { normalize } from "../../tools/research/historical.mjs";
import { toFrames } from "../../tools/research/frames.mjs";
const root = process.cwd(),
  req = createRequire(path.resolve("package.json")),
  { chromium } = req("playwright-core"),
  { build } = req("esbuild");
const out = path.resolve(process.env.F1_A5_EVIDENCE || "/tmp/f1-a5-browser");
await fs.mkdir(out, { recursive: true });
const key = "isolated-a5-browser",
  base = Date.UTC(2000, 0, 1);
const rc = (
  n,
  scope,
  driver_number,
  sector,
  lap_number,
  category,
  flag,
  session_key = 123,
) => ({
  session_key,
  date: new Date(base + n * 1000).toISOString(),
  scope,
  driver_number,
  sector,
  lap_number,
  category,
  flag,
});
const raw = [
  rc(0, "Sector", null, 12, 5, "Flag", "YELLOW"),
  rc(1, "Track", null, null, 6, "Flag", "YELLOW"),
  rc(2, "Driver", 44, null, 7, "Flag", "BLACK AND WHITE"),
  rc(3, "Sector", null, 12, 8, "Flag", "CLEAR"),
  rc(4, "Unexpected", null, 0, -1, "Flag", "GREEN"),
  rc(5, "Driver", null, null, 9, "Flag", "BLACK"),
  rc(6, "Track", null, null, 10, "SafetyCar", null),
  rc(7, "Driver", 44, null, 11, "investigation", null),
  rc(8, "Track", null, null, 12, "Flag", "RED", 999),
];
const controls = toFrames(
  "race_control",
  123,
  key,
  normalize("race_control", raw, 123),
);
const fixture = `import React from "react";import {createRoot} from "react-dom/client";import {Instrument} from "./sport/Instrument";import {bindFeed,publishedFeed} from "./sport/feed";
const key=${JSON.stringify(key)},base=${base},frames=[...["44","63"].map((car,i)=>({session:key,stamp:base,car,type:"position",values:{place:i+1,lap:1}})),...${JSON.stringify(controls)}];
const grant={key,region:"CN",from:base-1,expires:base+9000,scope:"isolated-test",reference:"synthetic"};
const input={key,mode:"replay",asOf:base+7000,source:"原创隔离赛控",frames};
const feed=bindFeed(input,key,grant,"isolated-test",base);
if(!feed||publishedFeed(key,base)||bindFeed(input,key,grant,"licensed-public",base))throw Error("Rights barrier");
createRoot(document.getElementById("root")).render(<Instrument feed={feed}/>);`;
const js = (
  await build({
    stdin: { contents: fixture, loader: "tsx", resolveDir: root },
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
const result = {
  scope:
    "original synthetic control records and legitimate published static F1DB",
  events: {},
  compare: {},
};
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "zh-CN",
  });
  const origin = "http://localhost:9912";
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== origin || !["GET", "HEAD"].includes(r.request().method()))
      return r.abort();
    if (u.pathname === "/a5")
      return r.fulfill({
        contentType: "text/html",
        body: '<meta charset="utf-8"><div id="root"></div><script src="/a5.js"></script>',
      });
    if (u.pathname === "/a5.js")
      return r.fulfill({ contentType: "application/javascript", body: js });
    let f = path.join(root, "dist", u.pathname);
    if (!existsSync(f) || !statSync(f).isFile()) {
      if (path.extname(f)) return r.abort();
      f = path.join(root, "dist", u.pathname.split("/")[1] + ".html");
    }
    if (!existsSync(f) || /\.(mp[34]|webm)$/i.test(f)) return r.abort();
    return r.fulfill({
      path: f,
      contentType:
        {
          ".js": "application/javascript",
          ".json": "application/json",
          ".css": "text/css",
          ".html": "text/html",
        }[path.extname(f)] || "application/octet-stream",
    });
  });
  const open = async (url) =>
    page.goto(origin + url, { waitUntil: "domcontentloaded" });
  await open("/a5");
  const kind = page.getByLabel("事件类别"),
    car = page.getByLabel("选择车辆"),
    slider = page.getByLabel("回放时间"),
    log = page.getByRole("region", { name: "事件日志" });
  await kind.selectOption("control");
  const logRows = async () => log.locator("tbody tr").allInnerTexts();
  const start = await logRows();
  assert.equal(start.length, 1);
  assert.match(
    start[0],
    /分区.*YELLOW.*范围 Sector.*扇区 12.*圈号 5.*2000-01-01T00:00:00.000Z/s,
  );
  result.events.start = start;
  await slider.focus();
  await slider.press("End");
  const all = await logRows();
  assert.equal(all.length, 8);
  assert.match(
    all[1],
    /全赛道.*YELLOW.*范围 Track.*圈号 6.*2000-01-01T00:00:01.000Z/s,
  );
  assert.match(all[2], /车手 44.*BLACK AND WHITE.*范围 Driver.*圈号 7/s);
  assert.match(all[3], /分区.*CLEAR.*圈号 8/s);
  assert.match(
    all[4],
    /^范围未知.*GREEN.*范围 未提供.*扇区 未提供.*圈号 未提供/s,
  );
  assert.match(all[5], /^车手范围 · 车号未知.*BLACK.*Driver/s);
  assert.match(all[6], /全赛道.*SafetyCar/s);
  assert.match(all[7], /车手 44.*赛控（非裁决）.*investigation/s);
  assert(all.every((x) => !x.includes("RED") && !x.includes("全场")));
  result.events.all = all;
  await page.screenshot({ path: out + "/control-all.png", fullPage: true });
  await car.selectOption("44");
  let selected = await logRows();
  assert.equal(selected.length, 7);
  assert(selected.some((x) => x.includes("BLACK AND WHITE")));
  assert(selected.some((x) => x.includes("investigation")));
  result.events.car44 = selected;
  await car.selectOption("63");
  selected = await logRows();
  assert.equal(selected.length, 5);
  assert(
    !selected.some(
      (x) => x.includes("BLACK AND WHITE") || x.includes("investigation"),
    ),
  );
  assert(selected.some((x) => x.startsWith("范围未知")));
  result.events.car63 = selected;
  await page.screenshot({ path: out + "/control-car63.png", fullPage: true });
  await slider.focus();
  await slider.press("Home");
  assert.deepEqual(await logRows(), start);
  await kind.selectOption("position");
  assert.equal((await logRows()).length, 1);

  const region = page.getByRole("region", { name: "逐站发车对完赛" });
  const compare = async (url, round) => {
    await open(url);
    await region
      .getByRole("button", { name: "查看逐站发车对完赛", exact: true })
      .click();
    await region.getByLabel("对照分站").selectOption(String(round));
    const table = region.locator("table");
    await table.waitFor();
    const heads = await table.locator("th").allTextContents();
    return (await table.locator("tbody tr").all()).map(async (r) =>
      Object.fromEntries(heads.map((h, i) => [h, r.locator("td").nth(i)])),
    );
  };
  const read = async () => {
    const table = region.locator("table");
    const heads = await table.locator("th").allTextContents();
    const rows = await table.locator("tbody tr").all();
    return Promise.all(
      rows.map(async (r) =>
        Object.fromEntries(
          (await r.locator("td").allTextContents()).map((v, i) => [
            heads[i],
            v,
          ]),
        ),
      ),
    );
  };
  const readCase = async (name, url, round) => {
    await compare(url, round);
    const r = await read();
    result.compare[name] = r;
    return r;
  };
  let r = await readCase(
    "abu",
    "/analysis?tool=compare&season=2026&a=max-verstappen&b=lando-norris",
    23,
  );
  assert.equal(r.length, 2);
  assert.deepEqual(
    r.map((x) => [
      x["初始发车格"],
      x["分类记载发车位"],
      x["正式完赛分类"],
      x["名次升降"],
    ]),
    [
      ["4", "4", "1", "+3"],
      ["7", "7", "5", "+2"],
    ],
  );
  await page.screenshot({ path: out + "/abu-2026.png", fullPage: true });
  await region.getByLabel("对照分站").selectOption("all");
  assert((await read()).length > 2);
  r = await readCase(
    "dns",
    "/analysis?tool=compare&season=2005&a=kimi-raikkonen&b=michael-schumacher",
    9,
  );
  assert.equal(r[0]["正式完赛分类"], "DNS");
  assert.equal(r[0]["名次升降"], "不计算");
  assert.match(r[0]["依据与限制"], /未发车/);
  assert.equal(r[1]["名次升降"], "+4");
  await page.screenshot({ path: out + "/dns-2005.png", fullPage: true });
  await region.getByLabel("对照分站").selectOption("1");
  r = await read();
  result.compare.pitLane = r;
  assert.equal(r[0]["初始发车格"], "10");
  assert.equal(r[0]["分类记载发车位"], "PL");
  assert.equal(r[0]["名次升降"], "不计算");
  r = await readCase(
    "dsq",
    "/analysis?tool=compare&season=2025&a=lewis-hamilton&b=esteban-ocon",
    2,
  );
  assert.deepEqual(
    r.map((x) => [x["初始发车格"], x["正式完赛分类"], x["名次升降"]]),
    [
      ["5", "DSQ", "不计算"],
      ["11", "5", "+6"],
    ],
  );
  await page.screenshot({ path: out + "/dsq-shanghai.png", fullPage: true });
  r = await readCase(
    "shared",
    "/analysis?tool=compare&season=1951&a=luigi-fagioli&b=juan-manuel-fangio",
    4,
  );
  assert.equal(r.length, 4);
  assert(
    r.every(
      (x) => x["名次升降"] === "不计算" && x["依据与限制"].includes("共享"),
    ),
  );
  assert(
    r.some((x) => x["正式完赛分类"] === "1" && x["初始发车格"] === "未知"),
  );
  await page.screenshot({ path: out + "/shared-1951.png", fullPage: true });
  r = await readCase(
    "teams",
    "/analysis?tool=compare&season=2026&group=teams&a=ferrari&b=mclaren",
    23,
  );
  assert.equal(r.length, 4);
  assert(
    r.slice(0, 2).every((x) => x["车手 / 构造商 / 车号"].includes("法拉利")),
  );
  assert(r.slice(2).every((x) => x["车手 / 构造商 / 车号"].includes("迈凯伦")));
  await open("/analysis?tool=compare&season=2027");
  await page
    .getByText("此赛季暂无已发布成绩。发车对完赛尚未公布。", { exact: false })
    .waitFor();
  assert.equal(await region.count(), 0);
  result.compare.future = "no inferred grid/finish";
  await page.screenshot({ path: out + "/future-2027.png", fullPage: true });
} finally {
  await browser.close();
  await fs.writeFile(out + "/controls.json", JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      eventCases: Object.keys(result.events),
      comparisonCases: Object.keys(result.compare),
    }),
  );
}
