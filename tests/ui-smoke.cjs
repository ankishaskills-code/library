/**
 * UI smoke test: renders every page as owner, receptionist, attendance operator, accountant, student
 * (mobile viewport), Super Admin and anonymous visitor, and fails on any 4xx/5xx, error boundary or
 * browser console error. Needs a running, seeded server and Playwright with Chromium.
 *   npm run test:ui            (TEST_BASE_URL defaults to http://localhost:3000)
 */
const { chromium } = require("playwright");
const B = process.env.TEST_BASE_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR || require("node:os").tmpdir();
const shoot = new Set(process.argv.slice(2)); // pass "all" to save screenshots to SHOTS_DIR
(async () => {
  const browser = await chromium.launch();
  const problems = [];
  async function session(name, loginUrl, body, opts = {}) {
    const ctx = await browser.newContext({ viewport: opts.mobile ? { width: 390, height: 844 } : { width: 1366, height: 860 }, extraHTTPHeaders: { origin: B } });
    if (loginUrl) { const r = await ctx.request.post(B + loginUrl, { data: body }); if (!r.ok()) throw new Error(`${name} login ${r.status()} ${await r.text()}`); }
    const page = await ctx.newPage();
    const errs = [];
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 200)); });
    page.on("pageerror", (e) => errs.push("pageerror: " + e.message.slice(0, 200)));
    return { ctx, page, async visit(path, shotName) {
      errs.length = 0;
      let status = 0;
      try { const r = await page.goto(B + path, { waitUntil: "networkidle", timeout: 30000 }); status = r ? r.status() : 0; }
      catch (e) { problems.push(`${name} ${path}: goto ${e.message.slice(0, 100)}`); return; }
      await page.waitForTimeout(300);
      const text = await page.evaluate(() => document.body.innerText);
      const bad = /Application error|Unhandled Runtime Error|Internal Server Error|Something went wrong/i.test(text);
      const finalUrl = page.url().replace(B, "");
      const errsF = errs.filter((e) => !/camera|NotAllowedError|Permission|favicon|Failed to load resource: the server responded with a status of 404/i.test(e));
      const line = `${String(status).padEnd(4)} ${name.padEnd(9)} ${path}${finalUrl !== path ? `  -> ${finalUrl}` : ""}${bad ? "  !!ERROR TEXT" : ""}${errsF.length ? "  console: " + errsF.join(" | ") : ""}`;
      console.log(line);
      if (status >= 400 || bad || errsF.length) problems.push(line);
      if (shotName && (shoot.has("all") || shoot.has(shotName))) await page.screenshot({ path: `${SHOTS}/${shotName}.png`, fullPage: false });
    } };
  }
  // ---- owner
  const o = await session("owner", "/api/t/saraswati/auth/login", { identifier: "9876500001", password: "Owner@12345" });
  const list = await (await o.ctx.request.get(B + "/api/t/saraswati/students?limit=3")).json();
  const sid = list.rows[0].student.id;
  const D = "/l/saraswati/dashboard";
  const ownerPages = ["", "/students", `/students/${sid}`, `/students/${sid}?tab=fees`, `/students/${sid}?tab=attendance`, `/students/${sid}?tab=memberships`, `/students/${sid}?tab=documents`, `/students/${sid}?tab=books`, `/students/${sid}/edit`, `/students/${sid}/id-card`, "/students/new",
    "/attendance", "/attendance/scan", "/plans", "/fees", "/fees/dues", "/fees/collect", "/seats", "/books", "/books?tab=issued", "/books?tab=newspapers", "/books?tab=magazines",
    "/operations", "/operations?tab=maintenance", "/operations?tab=holidays", "/operations?tab=visitors", "/engagement", "/engagement?tab=leaderboard", "/engagement?tab=exams", "/engagement?tab=materials", "/engagement?tab=quotes",
    "/r/notices", "/staff", "/notifications", "/reports", "/audit", "/billing", "/account", "/current-affairs",
    ...["profile","branding","hours","fees","reminders","portal","devices","branches","support"].map((t) => `/settings?tab=${t}`)];
  const shotMap = { "": "owner-dashboard", "/students": "owner-students", [`/students/${sid}`]: "owner-student-profile", "/seats": "owner-seats", "/fees": "owner-fees", "/reports": "owner-reports", "/attendance/scan": "owner-scan", [`/students/${sid}/id-card`]: "owner-idcard" };
  for (const p of ownerPages) await o.visit(D + p, shotMap[p]);
  for (const p of ["/reports?report=collections", "/reports?report=attendance", "/reports?report=dues", "/reports?report=students"]) await o.visit(D + p);
  await o.visit("/l/saraswati/gate", "gate");
  // ---- other staff roles
  for (const [n, id] of [["recept", "9811100001"], ["scanner", "9811100002"], ["account", "9811100003"]]) {
    const s = await session(n, "/api/t/saraswati/auth/login", { identifier: id, password: "Staff@12345" });
    for (const p of ["", "/students", `/students/${sid}`, "/attendance/scan", "/fees", "/fees/collect", "/staff", "/settings"]) await s.visit(D + p);
    await s.ctx.close();
  }
  // ---- student (mobile)
  const st = await session("student", "/api/t/saraswati/student/auth/login", { identifier: "9811110000", password: "Student@12345" }, { mobile: true });
  const S = "/l/saraswati/student";
  const stuShots = { "": "student-home", "/attendance": "student-attendance", "/fees": "student-fees", "/news": "student-news", "/id-card": "student-idcard" };
  for (const p of ["", "/attendance", "/id-card", "/fees", "/news", "/quiz", "/more", "/notices", "/library", "/profile", "/timer", "/feedback"]) await st.visit(S + p, stuShots[p]);
  // ---- admin
  const a = await session("admin", "/api/admin/auth/login", { identifier: "admin@granth.local", password: "Admin@12345" });
  const libs = ["", "/libraries", "/libraries/new", "/subscriptions", "/plans", "/news", "/sources", "/quizzes", "/tickets", "/announcements", "/admins", "/audit", "/jobs", "/settings"];
  for (const p of libs) await a.visit("/admin" + p, p === "" ? "admin-dashboard" : p === "/libraries" ? "admin-libraries" : undefined);
  const html = await a.page.goto(B + "/admin/libraries").then(() => a.page.$$eval("a[href^='/admin/libraries/']", (as) => as.map((x) => x.getAttribute("href")).filter((h) => !h.endsWith("/new"))));
  if (html[0]) await a.visit(html[0], "admin-library");
  // ---- public
  const pub = await session("public");
  for (const p of ["/", "/register", "/admin/login", "/l/saraswati/login", "/l/saraswati/student/login", "/l/saraswati/student/register", "/l/nosuchlib/login"]) await pub.visit(p, p === "/" ? "landing" : p === "/register" ? "register" : undefined);
  const real = problems.filter((p) => !p.includes("/l/nosuchlib/")); // unknown library must 404
  console.log("\n==== PROBLEMS ====\n" + (real.join("\n") || "none"));
  process.exitCode = real.length ? 1 : 0;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
