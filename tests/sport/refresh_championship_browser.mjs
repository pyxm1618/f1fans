/** Real Chrome verification, built product + locally generated verified fixture
 * slices from refresh_championship_control.py. Test-only future identities.
 */
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";
const root = path.resolve("dist");
const fixtureRoot = path.resolve(
  process.env.F1_CHAMPIONSHIP_FIXTURES || "../f1-r6-fix-evidence/fixtures",
);
const out = path.resolve(
  process.env.F1_CHAMPIONSHIP_EVIDENCE || "../f1-r6-fix-evidence/browser",
);
await fs.mkdir(out, { recursive: true });
const fixtureReport = JSON.parse(
  await fs.readFile(path.join(fixtureRoot, "champ-control.json"), "utf8"),
);
const source = "https://api.github.com/repos/f1db/f1db/releases?per_page=30";
const origin = "http://localhost:4296";
const names = {
  "george-russell": "拉塞尔",
  "kimi-antonelli": "安东内利",
  "oscar-piastri": "皮亚斯特里",
  "lando-norris": "诺里斯",
  mercedes: "梅赛德斯",
  mclaren: "迈凯伦",
};
const sha = (b) => createHash("sha256").update(b).digest("hex");
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});
const output = [];
try {
  for (const width of [390, 1366]) {
    for (const c of fixtureReport.cases) {
      const base = path.join(fixtureRoot, c.name);
      const raw = await fs.readFile(path.join(base, "manifest.json"));
      assert.equal(sha(raw), c.manifestSHA256);
      const manifest = JSON.parse(raw);
      const pre = "/sport/refresh/releases/" + c.manifestSHA256 + "/";
      const ptr = {
        version: 1,
        manifestSHA256: c.manifestSHA256,
        release: c.controlledSuccessor,
        publishedUTC: manifest.releases[1].published,
        source,
      };
      const loaded = [],
        faults = [];
      const ctx = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 900 },
        locale: "zh-CN",
      });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => faults.push(String(e)));
      await page.clock.setFixedTime(new Date("2027-12-28T00:00:00Z"));
      await ctx.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (
          u.origin !== origin ||
          route.request().method() !== "GET" ||
          /\.(mp4|mp3|webm|wav|m4a|ogg)$/.test(u.pathname)
        )
          return route.abort();
        const n = u.pathname;
        if (n === "/sport/refresh/active.json")
          return route.fulfill({ json: ptr });
        if (n.startsWith(pre)) {
          const name = n.slice(pre.length);
          loaded.push(name);
          if (name === "manifest.json")
            return route.fulfill({
              body: raw,
              contentType: "application/json",
            });
          assert(Object.hasOwn(manifest.files, name));
          const body = await fs.readFile(path.join(base, name));
          assert.equal(sha(body), manifest.files[name]);
          return route.fulfill({ body, contentType: "application/json" });
        }
        if (n.startsWith("/api/")) return route.fulfill({ json: { count: 0 } });
        let file = path.join(root, n);
        if (!(await fs.stat(file).catch(() => null))?.isFile()) {
          if (path.extname(n)) return route.fulfill({ status: 404, body: "" });
          file = path.join(root, n.split("/")[1] + ".html");
        }
        if (!(await fs.stat(file).catch(() => null))?.isFile())
          return route.fulfill({ status: 404, body: "" });
        return route.fulfill({
          path: file,
          contentType:
            {
              ".html": "text/html",
              ".js": "application/javascript",
              ".css": "text/css",
              ".json": "application/json",
              ".svg": "image/svg+xml",
              ".png": "image/png",
            }[path.extname(file)] || "application/octet-stream",
        });
      });
      await page.goto(origin + "/archive/seasons/2027?season=2027", {
        waitUntil: "domcontentloaded",
      });
      await page
        .locator("main footer")
        .getByText(/自动更新快照/)
        .waitFor();
      const scope = page.getByTestId("season-championship");
      const texts = [];
      for (const [index, k] of ["ds", "ts"].entries()) {
        const label = index === 0 ? "车手" : "车队";
        const v = scope.locator('[data-championship="' + k + '"]');
        const src = index === 0 ? c.sourceDriver : c.sourceConstructor;
        const id = src[index === 0 ? "driverId" : "constructorId"];
        const expected = c.expected[index]
          ? label + "冠军：" + names[c.expected[index]]
          : label + "积分领先：" + names[id];
        await page.waitForFunction(
          ([key, text]) =>
            document
              .querySelector('[data-championship="' + key + '"]')
              ?.textContent.includes(text),
          [k, expected],
        );
        const t = await v.innerText();
        assert(t.includes(expected));
        if (c.expected[index] === null) {
          assert(!t.includes(label + "冠军："), t);
          assert(t.includes(src.points + " 分"));
          assert(t.includes("冠军尚未由来源确认"));
        } else assert(!t.includes(label + "积分领先："), t);
        texts.push(t);
      }
      assert(
        loaded.includes("archive.json") &&
          loaded.includes("2027.json") &&
          loaded.includes("manifest.json"),
      );
      assert.deepEqual(faults, []);
      await scope.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(out, width + "-" + c.name + ".png"),
      });
      const sizes = await page.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      ]);
      assert(sizes[1] <= sizes[0] + 1 && sizes[2] <= sizes[0] + 1, sizes);
      output.push({
        viewport: width,
        case: c.name,
        actual: texts,
        loaded: [...new Set(loaded)],
        completedRaces: c.completedRaces,
      });
      // Real completed 2026 and pre-constructor-championship 1950 are still
      // sourced correctly, even when the newest controlled successor is active.
      if (c.name === "final") {
        for (const [y, driver, team] of [
          [2026, "安东内利", "梅赛德斯"],
          [1950, "法里纳", null],
        ]) {
          await page.goto(origin + "/archive/seasons/" + y + "?season=" + y, {
            waitUntil: "domcontentloaded",
          });
          await page
            .locator("main footer")
            .getByText(/自动更新快照/)
            .waitFor();
          const display = page.getByTestId("season-championship");
          await display
            .locator('[data-championship="ds"]')
            .getByText(/车手冠军：/)
            .waitFor();
          const t = await display.innerText();
          if (y === 2026) {
            assert(t.includes("车手冠军：" + driver));
            assert(t.includes("车队冠军：" + team));
          } else {
            assert(t.includes("车手冠军："));
            assert(!t.includes("车队冠军："));
            assert(t.includes("车队：暂无已公布积分"));
          }
          output.push({
            viewport: width,
            case: "real-history-" + y,
            actual: t,
          });
        }
      }
      await ctx.close();
    }
    // The previously audited bug is reproduced as a fully hashed legacy
    // versioned archive containing rank-first champion fields. Even with
    // 114 weather sessions, the old evidence semantics cannot be activated.
    const legacyBase = path.join(fixtureRoot, "first");
    const oldManifest = JSON.parse(
      await fs.readFile(path.join(legacyBase, "manifest.json"), "utf8"),
    );
    delete oldManifest.championEvidence;
    const oldArchive = JSON.parse(
      await fs.readFile(path.join(legacyBase, "archive.json"), "utf8"),
    );
    delete oldArchive.championEvidence;
    oldArchive.champions["2027"] = ["george-russell", "mercedes"];
    const archived = JSON.stringify(oldArchive);
    oldManifest.files["archive.json"] = sha(archived);
    const legacyRaw = JSON.stringify(oldManifest),
      legacyHash = sha(legacyRaw);
    const legacyPre = "/sport/refresh/releases/" + legacyHash + "/";
    const ctx = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
    });
    const page = await ctx.newPage(),
      requested = [];
    await ctx.route("**/*", async (route) => {
      const u = new URL(route.request().url()),
        n = u.pathname;
      if (
        u.origin !== origin ||
        route.request().method() !== "GET" ||
        /\.(mp4|mp3|webm|wav|m4a|ogg)$/.test(n)
      )
        return route.abort();
      if (n === "/sport/refresh/active.json")
        return route.fulfill({
          json: {
            version: 1,
            manifestSHA256: legacyHash,
            release: "2027.1.0",
            publishedUTC: oldManifest.releases[1].published,
            source,
          },
        });
      if (n.startsWith(legacyPre)) {
        const file = n.slice(legacyPre.length);
        requested.push(file);
        if (file === "manifest.json")
          return route.fulfill({
            body: legacyRaw,
            contentType: "application/json",
          });
        if (file === "archive.json")
          return route.fulfill({
            body: archived,
            contentType: "application/json",
          });
        return route.fulfill({
          path: path.join(legacyBase, file),
          contentType: "application/json",
        });
      }
      if (n.startsWith("/api/")) return route.fulfill({ json: { count: 0 } });
      let file = path.join(root, n);
      if (!(await fs.stat(file).catch(() => null))?.isFile()) {
        if (path.extname(n)) return route.fulfill({ status: 404, body: "" });
        file = path.join(root, n.split("/")[1] + ".html");
      }
      if (!(await fs.stat(file).catch(() => null))?.isFile())
        return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        path: file,
        contentType:
          {
            ".html": "text/html",
            ".js": "application/javascript",
            ".css": "text/css",
            ".json": "application/json",
            ".svg": "image/svg+xml",
          }[path.extname(file)] || "application/octet-stream",
      });
    });
    await page.goto(origin + "/archive/seasons/2027?season=2027", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="season-championship"]')
        ?.textContent.includes("车队：暂无已公布积分"),
    );
    await page
      .locator("main footer")
      .getByText(/内置已核快照/)
      .waitFor();
    const oldText = await page.getByTestId("season-championship").innerText();
    assert(!oldText.includes("车手冠军：") && !oldText.includes("车队冠军："));
    assert(
      requested.includes("manifest.json") &&
        !requested.includes("archive.json"),
      requested,
    );
    output.push({
      viewport: width,
      case: "legacy-wrong-cache-refused",
      actual: oldText,
      requested,
    });
    await ctx.close();
  }
} finally {
  await browser.close();
  await fs.writeFile(
    path.join(out, "summary.json"),
    JSON.stringify(
      {
        scope:
          "Actual generated browser archive and new cache, controls not real 2027 results",
        cases: output,
      },
      null,
      2,
    ),
  );
}
console.log(
  "PASS",
  output.length,
  "browser cases; both titles independent, actual historical titles retained",
);
