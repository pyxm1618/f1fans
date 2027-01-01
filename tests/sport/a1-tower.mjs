import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
const req = createRequire(process.cwd() + "/package.json");
const { chromium } = req("playwright-core");
const { build } = req("esbuild");
const dest = path.resolve(
  process.env.F1_A1_EVIDENCE || "/tmp/f1-a1-verification",
);
await fs.mkdir(dest, { recursive: true });
const fixture = `import React from 'react';import {createRoot} from 'react-dom/client';import {Instrument} from './sport/Instrument';import {bindFeed} from './sport/feed';
const key='isolated/GP/TEST', t=Date.UTC(2000,0,1);const frames=[{session:key,stamp:t,car:'A',type:'position',values:{place:1,lap:1}},{session:key,stamp:t,car:'B',type:'position',values:{place:2,lap:1}},{session:key,stamp:t,car:'B',type:'intervals',values:{leader:2.3,ahead:2.3}}];for(let i=1;i<=100;i++)frames.push({session:key,stamp:t+i*100,car:(i%2?'A':'B'),type:'telemetry',values:{speed:180+i}});
const feed=bindFeed({key,frames,asOf:t+10000,mode:'replay',source:'原创独立对照，不是真实赛事' },key,{key,region:'CN',from:t-1,expires:t+10001,scope:'isolated-test',reference:'A1-synthetic'},'isolated-test',t);if(!feed)throw Error('control did not bind');createRoot(document.getElementById('root')).render(<Instrument feed={feed}/>);`;
const script = (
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
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});
const p = await b.newPage();
const out = {};
try {
  await p.setContent("<meta charset=utf-8><div id=root></div>");
  await p.addScriptTag({ content: script });
  await p.getByRole("slider").waitFor();
  const tower = p.getByRole("region", { name: "计时塔" }).locator("tbody tr");
  const log = p.getByRole("region", { name: "事件日志" }).locator("tbody tr");
  const begin = await tower.allInnerTexts();
  assert.equal(await tower.count(), 2);
  out.begin = begin;
  await p.getByRole("slider").focus();
  await p.keyboard.press("End");
  await p.waitForTimeout(90);
  out.end = { tower: await tower.allInnerTexts(), events: await log.count() };
  assert.deepEqual(out.end.tower, begin);
  assert.equal(out.end.events, 80);
  assert.match(out.end.tower[1], /2.3/);
  await p.screenshot({ path: dest + "/replay-end.png" });
  await p
    .getByRole("region", { name: "计时塔" })
    .screenshot({ path: dest + "/timing-tower.png" });
  await p.getByLabel("事件类别").selectOption("position");
  assert.equal(await log.count(), 2);
  assert.deepEqual(await tower.allInnerTexts(), begin);
  await p.getByLabel("选择车辆").selectOption("B");
  assert.equal(await tower.count(), 1);
  assert.deepEqual(await tower.allInnerTexts(), [begin[1]]);
  await p.getByRole("slider").focus();
  await p.keyboard.press("Home");
  await p.waitForTimeout(90);
  assert.deepEqual(await tower.allInnerTexts(), [begin[1]]);
  out.filterAndSeek = true;
} finally {
  await b.close();
  await fs.writeFile(dest + "/tower.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
}
