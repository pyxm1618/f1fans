import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const root = process.cwd(),
  dest = path.resolve(process.env.F1_A1_EVIDENCE || "/tmp/f1-a1-verification");
const { chromium } = createRequire(root + "/package.json")("playwright-core");
await fs.mkdir(dest, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});
const ctx = await browser.newContext({
  locale: "zh-CN",
  viewport: { width: 390, height: 844 },
});
const p = await ctx.newPage();
const out = {},
  calls = [],
  errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
let fail = 0,
  retryAfter = "2",
  pending = false;
const origin = "http://localhost:4178";
await ctx.route("**/*", async (r) => {
  const u = new URL(r.request().url());
  if (u.origin !== origin) return r.abort();
  if (r.request().method() !== "GET") return r.abort();
  if (u.pathname.startsWith("/sport/")) calls.push(u.pathname);
  if (u.pathname === "/sport/v1/2025-sessions.json") {
    if (pending) await new Promise((r) => setTimeout(r, 700));
    if (fail === -1) return r.abort("internetdisconnected");
    if (fail)
      return r.fulfill({
        status: fail,
        headers: { "Retry-After": retryAfter },
        body: "",
      });
  }
  const f = path.join(root, "dist", u.pathname.slice(1));
  let file;
  try {
    file = await fs.stat(f);
    file = file.isFile() ? f : null;
  } catch {}
  if (!file) {
    if (path.extname(f)) return r.fulfill({ status: 404, body: "" });
    file = path.join(root, "dist", u.pathname.split("/")[1] + ".html");
  }
  await r.fulfill({
    path: file,
    contentType:
      {
        ".css": "text/css",
        ".js": "application/javascript",
        ".html": "text/html",
        ".json": "application/json",
        ".png": "image/png",
        ".svg": "image/svg+xml",
      }[path.extname(file)] || "application/octet-stream",
  });
});
async function go(u) {
  await p.goto(origin + u, { waitUntil: "domcontentloaded" });
}
const txt = (s) => p.getByText(s, { exact: false }).first();
const wait = async (s) => txt(s).waitFor();
const val = async (label, v) => {
  await p.getByLabel(label, { exact: true }).waitFor();
  await p.waitForFunction(
    ([label, v]) =>
      [...document.querySelectorAll("select")].some(
        (x) => x.getAttribute("aria-label") === label && x.value === v,
      ),
    [label, v],
  );
};
const noGrid = () =>
  p.getByText("此会话发车格尚未公布或未收录。", { exact: true }).count();
const noFast = () =>
  p.getByText("此会话未收录正式最快圈。", { exact: true }).count();
try {
  await go("/race-center/2025/2?phase=recap&session=SPRINT");
  await p.locator("#obs04 tbody tr").first().waitFor();
  out.sprintBefore = {
    url: p.url(),
    champion: await p.locator("#obs04 tbody tr").first().innerText(),
    link: await p
      .getByRole("link", { name: "查看圈速分析" })
      .getAttribute("href"),
  };
  await p.getByRole("link", { name: "查看圈速分析" }).click();
  await wait("干净圈速与胎衰");
  await val("会话", "SPRINT");
  assert.match(p.url(), /session=SPRINT/);
  await p.reload({ waitUntil: "domcontentloaded" });
  await val("会话", "SPRINT");
  out.sprintAfter = {
    url: p.url(),
    sessionSelectors: await p.getByLabel("会话", { exact: true }).count(),
  };
  await p.screenshot({ path: dest + "/sprint-context.png" });
  await p.getByLabel("会话", { exact: true }).selectOption("QUALIFYING");
  await wait("分析范围：2025 R2");
  await val("会话", "QUALIFYING");
  await p.getByRole("link", { name: "返回同场复盘" }).click();
  await wait("排位赛分类");
  assert.match(p.url(), /session=QUALIFYING/);
  await p.goBack();
  await val("会话", "QUALIFYING");
  await p.getByLabel("会话", { exact: true }).selectOption("RACE");
  await val("会话", "RACE");
  await p.goBack();
  await val("会话", "QUALIFYING");
  await go("/analysis?tool=pace&season=2027&round=5&session=SPRINT");
  await wait("此分站无所选会话");
  assert.equal(await txt("可比样本 0").count(), 0);
  out.sessionRoundTrips = true;
  await go(
    "/analysis?tool=compare&season=2000&a=nick-heidfeld&b=michael-schumacher",
  );
  await p.locator("tbody tr").first().waitFor();
  out.heidfeld = await p.locator("tbody tr").first().innerText();
  out.statHeaders = await p.locator("thead").innerText();
  assert.equal(
    await p.locator("tbody tr").first().locator("td").nth(6).innerText(),
    "11",
  );
  await p.screenshot({ path: dest + "/stats.png" });
  // Re-open actual comparison pages; previously absent no-scoring shared drivers must be selectable.
  async function statsPage(url, counts, shot) {
    await go(url);
    const tr = p.locator("tbody tr").first();
    await tr.waitFor();
    const values = await tr.locator("td").allInnerTexts();
    for (const [index, expected] of Object.entries(counts))
      assert.equal(values[Number(index)], String(expected));
    await tr.scrollIntoViewIfNeeded();
    await p.screenshot({ path: dest + "/" + shot + ".png" });
    return { values, headers: await p.locator("thead th").allInnerTexts() };
  }
  out.rosier = await statsPage(
    "/analysis?tool=compare&season=1950&a=louis-rosier&b=nino-farina",
    { 2: 6, 9: 6, 10: 1 },
    "rosier-1950",
  );
  out.lotus = await statsPage(
    "/analysis?tool=compare&season=1964&group=teams&a=lotus&b=ferrari",
    { 2: 46, 6: 24 },
    "lotus-1964",
  );
  out.shared = [];
  for (const id of [
    "jimmy-davies",
    "marshall-teague",
    "bob-scott",
    "george-fonder",
  ])
    out.shared.push(
      await statsPage(
        "/analysis?tool=compare&season=1954&a=" + id + "&b=nino-farina",
        { 2: 1, 9: 0, 10: 1 },
        "1954-" + id,
      ),
    );
  out.modern = await statsPage(
    "/analysis?tool=compare&season=2026&group=teams&a=mercedes&b=ferrari",
    { 2: 46, 6: 4, 9: 46, 10: 0 },
    "mercedes-2026",
  );
  pending = true;
  await go("/race-center/2025/2?phase=overview&session=RACE");
  await p.getByRole("heading", { name: /发车格/ }).waitFor();
  assert.equal(await noGrid(), 0);
  await p
    .getByText("同年、同站、同会话初始发车格（非实际发车位置）", {
      exact: true,
    })
    .waitFor();
  pending = false;
  fail = 429;
  retryAfter = "2";
  await go("/race-center/2025/2?phase=overview&session=RACE");
  await wait("请求过于频繁");
  assert.equal(await noGrid(), 0);
  const retry = p.getByRole("button", { name: "重新读取" });
  assert(await retry.isDisabled());
  const before = calls.filter((s) => s.endsWith("2025-sessions.json")).length;
  await retry.scrollIntoViewIfNeeded();
  await p.screenshot({ path: dest + "/grid-error.png" });
  await retry.locator("..").screenshot({ path: dest + "/grid-status.png" });
  await p.getByRole("link", { name: "计时台", exact: true }).click();
  await p
    .locator("#obs05")
    .getByText(/请求过于频繁/)
    .waitFor();
  assert.equal(await noFast(), 0);
  assert.equal(
    calls.filter((s) => s.endsWith("2025-sessions.json")).length,
    before,
  );
  fail = 0;
  await retry.waitFor();
  await p.waitForFunction(() =>
    [...document.querySelectorAll("button")].some(
      (b) => b.textContent === "重新读取" && !b.disabled,
    ),
  );
  await retry.click();
  await p.getByText("正式最快圈；不是逐圈遥测", { exact: true }).waitFor();
  out.grid429 = {
    noFalseAbsence: true,
    retryDisabledDuringWindow: true,
    restoredFastestLap: true,
  };
  for (const status of [500, 401, 403, 404, -1]) {
    fail = status;
    await go("/race-center/2025/2?phase=overview&session=RACE");
    await retry.waitFor();
    assert.equal(await noGrid(), 0);
    const message = await retry.locator("..").innerText();
    fail = 0;
    await retry.click();
    await p
      .getByText("同年、同站、同会话初始发车格（非实际发车位置）", {
        exact: true,
      })
      .waitFor();
    out["status" + status] = message;
  }
  await go("/race-center/2027/5?phase=overview&session=RACE");
  await p
    .getByText("此会话发车格尚未公布或未收录。", { exact: true })
    .waitFor();
  assert.equal(await retry.count(), 0);
  out.emptySuccess = true;
  out.errors = errors;
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await fs.writeFile(dest + "/web.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
}
