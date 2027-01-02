import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const root = process.cwd(),
  dir = path.resolve(process.env.F1_A2_EVIDENCE || "/tmp/f1-a2-check");
await fs.mkdir(dir, { recursive: true });
const { chromium } = createRequire(root + "/package.json")("playwright-core");
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: "zh-CN",
  timezoneId: "Asia/Shanghai",
});
const origin = "http://localhost:4196",
  out = {},
  errors = [];
await ctx.route("**/*", async (r) => {
  const u = new URL(r.request().url());
  if (
    u.origin !== origin ||
    r.request().method() !== "GET" ||
    /\.(mp4|webm|mp3|wav|ogg)$/.test(u.pathname)
  )
    return r.abort();
  if (u.pathname.startsWith("/api/")) return r.fulfill({ json: { count: 0 } });
  let f = path.join(root, "dist", u.pathname);
  if (!(await fs.stat(f).catch(() => null))?.isFile())
    f = path.join(root, "dist", "index.html");
  return r.fulfill({
    path: f,
    contentType:
      {
        ".json": "application/json",
        ".css": "text/css",
        ".js": "application/javascript",
        ".html": "text/html",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
      }[path.extname(f)] || "application/octet-stream",
  });
});
const p = await ctx.newPage();
p.setDefaultTimeout(10000);
p.on("pageerror", (e) => errors.push(String(e)));
const go = async (q, sel) => {
  await p.goto(origin + q, { waitUntil: "domcontentloaded" });
  await p.locator(sel).first().waitFor();
};
const shot = async (n, loc) => {
  if (loc) await loc.scrollIntoViewIfNeeded();
  await p.screenshot({ path: dir + "/" + n + ".png" });
};
const txt = async (t) => p.getByText(t, { exact: false }).first().waitFor();
const row = (year, round) =>
  p.locator("tbody tr,.sp-list article").filter({
    has: p.locator('a[href*="/race-center/' + year + "/" + round + '?"]'),
  });
const opt = async (l, filter) =>
  await p
    .getByLabel(l)
    .locator("option")
    .evaluateAll(
      (xs, filter) =>
        xs
          .filter((x) => x.textContent.includes(filter))
          .map((x) => [x.value, x.textContent]),
      filter,
    );
try {
  await go("/race-center/2024/16?phase=recap&session=RACE", "#obs04 tbody tr");
  const result = p.locator("#obs04 tr").filter({ hasText: "科拉平托" });
  out.colapintoClass = await result.innerText();
  assert.match(out.colapintoClass, /12/);
  await result.getByRole("link").click();
  await p.locator("tbody tr").first().waitFor();
  const r16 = row(2024, 16);
  await r16.waitFor();
  assert.equal(await r16.count(), 1);
  out.colapintoProfile = await r16.innerText();
  assert.match(out.colapintoProfile, /12.*正式分类/);
  await shot("01-colapinto", r16);
  await r16.getByRole("link").first().click();
  await p.locator("#obs04 tbody tr").first().waitFor();
  assert.match(p.url(), /2024\/16/);
  await go("/archive/teams/williams?season=2024", "tbody tr");
  const teamRow = row(2024, 16);
  await teamRow.locator("summary").click();
  assert.equal(
    await teamRow.getByRole("link", { name: "科拉平托", exact: true }).count(),
    1,
  );
  await teamRow.getByRole("link", { name: "科拉平托", exact: true }).click();
  await row(2024, 16).waitFor();
  await go("/archive/drivers/oliver-bearman?season=2024", "tbody tr");
  assert.match(await p.locator("main").innerText(), /法拉利/);
  assert.match(await p.locator("main").innerText(), /哈斯/);
  await go("/archive/drivers/charles-leclerc?season=2025", "tbody tr");
  assert.match(await row(2025, 2).innerText(), /取消资格/);
  await go("/archive/drivers/felipe-drugovich?season=2024", "main h1");
  await txt("名册及已收录");
  out.testOnly = await p.locator("main").innerText();
  assert(!out.testOnly.includes("正式分类（非单凭名册判定发车）"));
  await shot("02-test-only");
  await go("/standings?season=1983&group=teams", "tbody tr");
  let choices = await opt("对象", "Lotus");
  assert.equal(choices.length, 2);
  assert.equal(new Set(choices.map((x) => x[0])).size, 2);
  out.lotus = [];
  for (const [value, label] of choices) {
    await p.getByLabel("对象").selectOption(value);
    await p.locator("table").nth(1).locator("tbody tr").last().waitFor();
    const v = await p
      .locator("table")
      .nth(1)
      .locator("tbody tr")
      .last()
      .locator("td")
      .allInnerTexts();
    assert.equal(v[2], label.includes("Renault") ? "11" : "1");
    out.lotus.push({ label, v });
    await shot(
      "03-lotus-" + (label.includes("Renault") ? "renault" : "ford"),
      p.locator("table").nth(1).locator("tbody tr").last(),
    );
  }
  await go(
    "/analysis?tool=compare&season=1983&group=teams&a=lotus&b=renault",
    "tbody tr",
  );
  let metrics = p.locator("tbody tr").first().locator("td");
  assert.equal(await metrics.nth(1).innerText(), "无单一积分身份");
  let variants = await opt("对象 A", "Lotus");
  out.compare = [];
  for (const [value, label] of variants.filter((x) => !x[1].includes("汇总"))) {
    await p.getByLabel("对象 A").selectOption(value);
    const v = await metrics.allInnerTexts();
    assert.equal(v[1], label.includes("Renault") ? "11" : "1");
    out.compare.push(v);
  }
  await go("/standings?season=2018&group=teams", "tbody tr");
  choices = await opt("对象", "Force India");
  assert.equal(choices.length, 2);
  assert.equal(new Set(choices.map((x) => x[0])).size, 2);
  out.ambiguous = [];
  for (const [value] of choices) {
    await p.getByLabel("对象").selectOption(value);
    await txt("此身份无法唯一追踪");
    assert.equal(await p.locator("table").count(), 1);
    out.ambiguous.push(await p.locator("main section").last().innerText());
  }
  assert(out.ambiguous.some((x) => x.includes("52")));
  assert(out.ambiguous.some((x) => x.includes("积分 0")));
  await shot("04-force-india");
  await go("/schedule?season=2027&month=10", ".sp-list article");
  assert.equal(await row(2027, 20).count(), 0);
  await p.getByLabel("月份").selectOption("11");
  await row(2027, 20).waitFor();
  assert.match(await row(2027, 20).innerText(), /11\/1/);
  await p.getByLabel("日期").selectOption("01");
  await row(2027, 20).waitFor();
  out.mexico = await row(2027, 20).innerText();
  await shot("05-mexico", row(2027, 20));
  await go("/schedule?season=2025&month=11", ".sp-list article");
  const season = JSON.parse(
      await fs.readFile(root + "/dist/sport/v1/2025.json", "utf8"),
    ),
    qat = season.races.find((r) => r.grandPrixId === "qatar");
  assert.equal(await row(2025, qat.round).count(), 0);
  await p.getByLabel("月份").selectOption("12");
  await row(2025, qat.round).waitFor();
  out.qatar = await row(2025, qat.round).innerText();
  await shot("06-qatar", row(2025, qat.round));
  out.shared = [];
  for (const [year, round, names] of [
    [1951, 4, ["Luigi Fagioli", "Juan Manuel Fangio"]],
    [1956, 1, ["Luigi Musso", "Juan Manuel Fangio"]],
    [1957, 5, ["Tony Brooks", "Stirling Moss"]],
  ]) {
    await go("/schedule?season=" + year, ".sp-list article");
    const card = row(year, round);
    const summary = await card.innerText();
    assert(
      summary.includes("共同第1") && names.every((n) => summary.includes(n)),
    );
    out.shared.push(summary);
    await shot("07-shared-" + year, card);
    await card.getByRole("link").first().click();
    await p.locator("#obs04 tbody tr").first().waitFor();
    const official = await p.locator("#obs04 tbody tr").allInnerTexts();
    assert(official.filter((r) => r.startsWith("1\t")).length === 2);
    await go("/archive/seasons/" + year, "tbody tr");
    const d = await row(year, round).innerText();
    assert(names.every((n) => d.includes(n)));
  }
  await go("/schedule?season=2025", ".sp-list article");
  assert.match(await row(2025, 2).innerText(), /皮亚斯特里/);
  assert(!(await row(2025, 2).innerText()).includes("共同第1"));
  await p.clock.setFixedTime(new Date("2027-04-18T06:59:00Z"));
  await go("/race-center?season=2027", ".sp-feature h2");
  await txt("0天 00:01:00");
  out.before = await p.locator(".sp-feature").innerText();
  assert.match(out.before, /上海/);
  await shot("08-before");
  await p.clock.setFixedTime(new Date("2027-04-18T07:01:00Z"));
  await p.waitForTimeout(1300);
  out.after = await p.locator(".sp-feature").innerText();
  assert.notEqual(out.after, out.before);
  assert(!(await p.locator(".sp-feature h2").innerText()).includes("上海"));
  assert(out.after.includes("预定倒计时"));
  await shot("09-after");
  await p.reload();
  await p.locator(".sp-feature h2").waitFor();
  assert(!(await p.locator(".sp-feature h2").innerText()).includes("上海"));
  out.errors = errors;
  assert.deepEqual(errors, []);
} finally {
  out.finalUrl = p.url();
  out.lastMain = await p
    .locator("main")
    .innerText()
    .catch(() => null);
  await fs.writeFile(dir + "/controls.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
  await browser.close();
}
