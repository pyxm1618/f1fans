import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const root = path.resolve("dist");
const out = path.resolve(
  process.env.F1_R3_EVIDENCE || "../f1-r3-evidence/browser",
);
const origin = "http://localhost:4274";
await fs.mkdir(out, { recursive: true });
const manifest = JSON.parse(
  await fs.readFile(path.join(root, "sport/v1/manifest.json"), "utf8"),
);
const readSeason = async (year) =>
  JSON.parse(
    await fs.readFile(path.join(root, "sport/v1", year + ".json"), "utf8"),
  );
const sourceLeaders = async (year) => {
  const s = await readSeason(year);
  return s.ds
    .filter((r) =>
      ["1", "2", "3"].includes(
        String(r[manifest.columns.ds.indexOf("positionText")]),
      ),
    )
    .map((r) => [
      r[manifest.columns.ds.indexOf("positionText")],
      r[manifest.columns.ds.indexOf("points")],
    ]);
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const receipts = {};
try {
  for (const width of [390, 1366]) {
    const context = await browser.newContext({
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
      viewport: { width, height: 844 },
    });
    const errors = [],
      external = [],
      result = {};
    receipts[width] = result;
    await context.route("**/*", async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin !== origin) {
        external.push(req.url());
        return route.abort();
      }
      if (
        req.method() !== "GET" ||
        /\.(webm|mp4|mp3|wav|ogg|m4a)$/i.test(u.pathname)
      )
        return route.abort();
      if (u.pathname.startsWith("/api/"))
        return route.fulfill({ json: { count: 0 } });
      let file = path.join(root, u.pathname);
      if (!(await fs.stat(file).catch(() => null))?.isFile()) {
        if (path.extname(u.pathname)) return route.abort();
        file = path.join(root, u.pathname.split("/")[1] + ".html");
      }
      if (!(await fs.stat(file).catch(() => null))?.isFile())
        return route.abort();
      return route.fulfill({
        path: file,
        contentType:
          {
            ".json": "application/json",
            ".html": "text/html",
            ".css": "text/css",
            ".js": "application/javascript",
            ".svg": "image/svg+xml",
            ".png": "image/png",
          }[path.extname(file)] || "application/octet-stream",
      });
    });
    const page = await context.newPage();
    page.on("pageerror", (err) => errors.push(String(err)));
    page.setDefaultTimeout(10000);
    await page.clock.setFixedTime(new Date("2027-01-02T02:25:00Z"));
    const go = (u) => page.goto(origin + u, { waitUntil: "domcontentloaded" });
    const picture = async (name, scope) => {
      if (scope) await scope.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(out, width + "-" + name + ".png"),
      });
      const w = await page.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      ]);
      assert(w[1] <= w[0] + 1 && w[2] <= w[0] + 1, w);
    };
    const seasonTop = (year) =>
      page.getByRole("region", { name: year + " 赛季积分前三", exact: true });
    const leads = async (year) => {
      const v = seasonTop(year);
      await v.locator("li").last().waitFor();
      const got = await v
        .locator("li")
        .evaluateAll((n) =>
          n.map((e) => [
            e.querySelector(".sp-no").textContent,
            Number(e.querySelector("strong").textContent.replace(" 分", "")),
          ]),
        );
      assert.deepEqual(got, await sourceLeaders(year));
      return v.locator("li").allInnerTexts();
    };
    await go("/race-center");
    await page.locator(".sp-podium-card").last().waitFor();
    assert.match(
      await page.locator(".sp-feature").innerText(),
      /阿布扎比.*维斯塔潘.*1\.672/s,
    );
    result.defaultStandings = await leads(2026);
    assert.deepEqual(
      result.defaultStandings.map((x) => x.replace(/\s+/g, " ")),
      ["1 安东内利 442 分", "2 维斯塔潘 341 分", "3 拉塞尔 294 分"],
    );
    assert.match(await page.locator(".sp-podium").innerText(), /皮亚斯特里/);
    await page
      .locator(".sp-next-card")
      .getByRole("heading", { name: /巴林/ })
      .waitFor();
    await picture("center", page.locator(".sp-feature"));
    await seasonTop(2026).getByRole("link", { name: "完整积分榜 →" }).click();
    await page.waitForURL(
      (u) =>
        u.pathname === "/standings" &&
        u.searchParams.get("season") === "2026" &&
        u.searchParams.get("group") === "drivers",
    );
    await page.locator("tbody tr").first().waitFor();
    assert.match(
      await page.locator("tbody tr").first().innerText(),
      /安东内利.*442/s,
    );
    await page.goBack();
    assert.deepEqual(await leads(2026), result.defaultStandings);
    await go("/race-center?season=2025");
    result.historicalStandings = await leads(2025);
    assert(!result.historicalStandings.some((x) => x.includes("442 分")));
    await go("/race-center?season=2027");
    await seasonTop(2027)
      .getByText("此赛季暂无已发布的积分前三", { exact: false })
      .waitFor();
    assert.equal(await seasonTop(2027).locator("li").count(), 0);
    assert.equal(await page.locator(".sp-podium-card").count(), 0);
    result.future = await seasonTop(2027).innerText();
    await picture("future", seasonTop(2027));

    await go("/race-center/2026/2?phase=recap&session=RACE");
    let link = page.getByRole("link", { name: "车手与车队比较", exact: true });
    await link.click();
    await page.waitForURL(
      (u) =>
        u.pathname === "/analysis" &&
        u.searchParams.get("round") === "2" &&
        u.searchParams.get("season") === "2026",
    );
    const panel = page.getByRole("region", { name: "逐站发车对完赛" });
    const round = panel.getByLabel("对照分站");
    const open = async () => {
      await panel.waitFor();
      const button = panel.getByRole("button", {
        name: "查看逐站发车对完赛",
        exact: true,
      });
      if (await button.count()) await button.click();
      await round.waitFor();
    };
    const rr = () => panel.locator("tbody tr");
    const checkRound = async (value, anyRx) => {
      await open();
      assert.equal(await round.inputValue(), value);
      const rows = await rr().allInnerTexts();
      if (value !== "all" && value !== "999") {
        assert(rows.length > 0, rows);
        assert(
          rows.every((x) => x.startsWith("R" + value + " · ")),
          rows,
        );
      }
      if (anyRx)
        assert(
          rows.some((x) => anyRx.test(x)),
          rows,
        );
      return rows;
    };
    result.chinaEntry = await checkRound("2", /维斯塔潘.*8\s+8\s+DNF/s);
    assert(result.chinaEntry.some((x) => /安东内利.*1\s+1\s+1\s+0/s.test(x)));
    await picture("china-entry", panel);
    await page.getByLabel("对象 B").selectOption("george-russell");
    await page.waitForURL((u) => u.searchParams.get("b") === "george-russell");
    result.chinaOtherDriver = await checkRound("2", /拉塞尔.*2\s+2\s+2\s+0/s);
    await picture("china-new-driver", panel);
    await round.selectOption("3");
    await page.waitForURL((u) => u.searchParams.get("round") === "3");
    result.nextRound = await checkRound("3", /拉塞尔.*2\s+2\s+4\s+-2/s);
    await page.goBack();
    assert.deepEqual(await checkRound("2"), result.chinaOtherDriver);
    await page.goForward();
    assert.deepEqual(await checkRound("3"), result.nextRound);
    await page.goBack();
    await page.getByLabel("类别").selectOption("constructorId");
    await page.waitForURL((u) => u.searchParams.get("group") === "teams");
    result.chinaTeams = await checkRound("2");
    await page.getByLabel("对象 B").selectOption("ferrari");
    await page.waitForURL((u) => u.searchParams.get("b") === "ferrari");
    result.chinaOtherTeam = await checkRound("2", /法拉利/);
    await picture("china-teams", panel);
    // Click an actual comparison result, then browser-back restores the query scope.
    await panel
      .getByRole("link", { name: /^R2 · 中国/ })
      .first()
      .click();
    await page.waitForURL((u) => u.pathname === "/race-center/2026/2");
    await page.goBack();
    assert.deepEqual(await checkRound("2"), result.chinaOtherTeam);
    await round.selectOption("all");
    await page.waitForURL((u) => u.searchParams.get("round") === "all");
    assert((await checkRound("all")).length > result.chinaOtherTeam.length);
    await page.reload({ waitUntil: "domcontentloaded" });
    result.allPersisted = (await checkRound("all")).length;
    await round.selectOption("2");
    await page.waitForURL((u) => u.searchParams.get("round") === "2");
    await page.getByLabel("赛季", { exact: true }).selectOption("2025");
    await page.waitForURL(
      (u) =>
        u.searchParams.get("season") === "2025" && !u.searchParams.has("round"),
    );
    // Selecting a different season receives that season's default, not an old station identity.
    const latest2025 = (await readSeason(2025)).races
      .filter((r) => r.classified)
      .at(-1).round;
    result.changedSeason = await checkRound(String(latest2025));
    await page.goBack();
    assert.deepEqual(await checkRound("2"), result.chinaOtherTeam);
    await go("/analysis?tool=compare&season=2026&round=999");
    await open();
    assert.equal(await round.inputValue(), "999");
    assert.equal(await rr().count(), 0);
    await panel.getByText("无此分站", { exact: false }).first().waitFor();
    result.invalidRound = await panel.innerText();
    await go("/analysis?tool=compare&season=2026");
    result.noRoundDefault = await checkRound(
      "23",
      /维斯塔潘.*4\s+4\s+1\s+\+3/s,
    );
    await go("/analysis?tool=compare&season=2027&round=5");
    await page
      .getByText("此赛季暂无已发布成绩。发车对完赛尚未公布。", { exact: false })
      .waitFor();
    assert.equal(await panel.count(), 0);
    assert.deepEqual(errors, []);
    assert(
      !external.some((u) =>
        /openf1|jolpi|met\.no|noaa-gfs|ncei\.noaa/i.test(u),
      ),
      external,
    );
    console.log(
      "PASS",
      width,
      "real station and standings, history back/forward, team/driver, season change, all/invalid/default/future",
    );
    await context.close();
  }
} finally {
  await browser.close();
  await fs.writeFile(
    path.join(out, "checks.json"),
    JSON.stringify(receipts, null, 2),
  );
}
