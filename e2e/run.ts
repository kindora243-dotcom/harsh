// Drives the built app in a phone-sized browser through every role. Run `npm run build` first.
// Needs Playwright with Chromium. Uses a throwaway in-memory database.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axe = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const shots = "e2e/screenshots";
mkdirSync(shots, { recursive: true });

const db = await openDb({ memory: true });
const server = createApp(db).listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;
const browser = await chromium.launch();
const problems: string[] = [];
const PASSWORD = "sunny-school-9";
const step = (s: string) => console.log("✓", s);

async function phone() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e: Error) => problems.push(`page error: ${e.message}`));
  page.on("console", (m: { type(): string; text(): string }) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  await page.goto(base);
  return page;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;
async function check(page: Page, name: string) {
  await page.waitForFunction(() => !document.querySelector(".loading"));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200); // colour transitions
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (overflow > 0) problems.push(`${name}: scrolls sideways by ${overflow}px`);
  const spilling = await page.evaluate(() => [...document.querySelectorAll(".card input, .card select, .card button, .card a")]
    .filter((e) => e.getBoundingClientRect().right > e.closest(".card")!.getBoundingClientRect().right - 4 && !e.matches(".card")).length);
  if (spilling) problems.push(`${name}: ${spilling} controls spill out of their card`);
  await page.evaluate(axe);
  const found = await page.evaluate("axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] })");
  for (const v of found.violations) problems.push(`${name}: ${v.id} ${v.nodes.map((n: { html: string }) => n.html.slice(0, 120)).join(" | ")}`);
}
const go = async (page: Page, path: string) => { await page.goto(base + path); await page.waitForFunction(() => !document.querySelector(".loading")); };
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { name }).first().waitFor();
async function signIn(page: Page, role: string, code: string, email: string, password: string) {
  await go(page, `/signin/${role}`);
  await page.getByLabel("School code").fill(code);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

try {
  // ---- Admin sets the school up
  const admin = await phone();
  await check(admin, "01-welcome");
  await admin.getByRole("link", { name: "Register your school" }).click();
  await admin.getByRole("button", { name: "Create school" }).click();
  await admin.getByText("Enter the school name.").waitFor();
  await check(admin, "02-register-errors");
  await admin.getByLabel("School name").fill("Green Valley School");
  await admin.getByLabel("Your name").fill("Meera Shah");
  await admin.getByLabel("Email").fill("meera@example.com");
  await admin.getByLabel("Password").fill(PASSWORD);
  await admin.getByRole("button", { name: "Create school" }).click();
  await heading(admin, "Green Valley School");
  await check(admin, "03-admin-home-empty");
  await go(admin, "/profile");
  const code = (await admin.locator(".code").textContent()) as string;
  assert.match(code, /^[A-Z2-9]{6}$/);
  await check(admin, "04-school-profile");
  await admin.getByRole("button", { name: "Sign out" }).click();
  await heading(admin, "SchoolHub");
  await signIn(admin, "admin", code, "meera@example.com", "wrong-password");
  await admin.getByText("is not correct").waitFor();
  await admin.getByLabel("Password").fill(PASSWORD);
  await admin.getByRole("button", { name: "Sign in" }).click();
  await heading(admin, "Green Valley School");
  step("admin registers a school, signs out and signs back in");

  await go(admin, "/students");
  await check(admin, "05-students-empty");
  for (const [name, cls, custom, email] of [
    ["Asha Verma", "5", "", "parent@example.com"], ["Dev Rao", "5", "", ""], ["Ira Khan", "5", "", "other@example.com"], ["Kabir Das", "other", "Nursery A", ""],
  ]) {
    await go(admin, "/students/new");
    await admin.getByLabel("Full name").fill(name);
    await admin.getByLabel("Class", { exact: true }).selectOption(cls);
    if (custom) {
      await admin.getByRole("button", { name: "Add student" }).click();
      await admin.getByText("Enter the class name, for example").waitFor();
      await check(admin, "06-custom-class-required");
      await admin.getByLabel("Class name").fill(custom);
    }
    if (email) await admin.getByLabel("Email (optional)").fill(email);
    await admin.getByRole("button", { name: "Add student" }).click();
    await heading(admin, name!);
  }
  await admin.getByText("Nursery A").waitFor();
  await go(admin, "/students");
  await check(admin, "07-students");
  step("admin adds students, including a required custom class");

  await go(admin, "/teachers/new");
  await admin.getByLabel("Full name").fill("Rohan Iyer");
  await admin.getByLabel("Email").fill("rohan@example.com");
  await admin.getByText("Grade 5", { exact: true }).click();
  await check(admin, "08-teacher-form");
  await admin.getByRole("button", { name: "Add teacher" }).click();
  await heading(admin, "Teacher access");
  step("admin adds a teacher");

  // ---- Teacher access
  const teacher = await phone();
  await signIn(teacher, "teacher", code, "rohan@example.com", "guess-guess");
  await teacher.getByText("ask your school admin to enable your access").waitFor();
  await check(teacher, "09-teacher-blocked");
  const toggle = admin.getByRole("switch", { name: "Sign-in access for Rohan Iyer" });
  await toggle.click();
  const temporary = (await admin.locator(".code").textContent()) as string;
  await check(admin, "10-teacher-access");
  await signIn(teacher, "teacher", code, "rohan@example.com", temporary);
  await heading(teacher, "Choose your password");
  await teacher.getByLabel("Temporary password").fill(temporary);
  await teacher.getByLabel("New password").fill(PASSWORD);
  await teacher.getByRole("button", { name: "Save password" }).click();
  await heading(teacher, "Hello, Rohan Iyer");
  await check(teacher, "11-teacher-home");
  step("teacher is blocked until enabled, then chooses a password");

  // ---- Attendance
  await teacher.getByRole("link", { name: "Attendance", exact: true }).last().click();
  const card = (name: string) => teacher.locator(".mark", { hasText: name });
  await card("Asha").waitFor();
  assert.deepEqual(await teacher.locator("select option").allTextContents(), ["Grade 5 (3)"]);
  const colour = (name: string) => card(name).evaluate((e: Element) => getComputedStyle(e).backgroundColor);
  await card("Asha").click();
  await card("Asha").getByText("Present").waitFor();
  await teacher.getByText("Saved", { exact: true }).waitFor();
  await teacher.waitForTimeout(200);
  assert.equal(await colour("Asha"), "rgb(21, 128, 61)");
  for (let i = 0; i < 5; i++) await card("Dev").click(); // fast taps end on Present
  await card("Dev").click(); // ...and one more: Absent
  await card("Dev").getByText("Absent").waitFor();
  await teacher.waitForTimeout(200);
  assert.equal(await colour("Dev"), "rgb(185, 28, 28)");
  await teacher.getByText("Saved", { exact: true }).waitFor();
  await check(teacher, "12-attendance");
  await teacher.reload();
  await card("Asha").getByText("Present").waitFor();
  await card("Dev").getByText("Absent").waitFor();
  await card("Ira").getByText("Not marked").waitFor();
  await teacher.route("**/api/attendance", (r: { abort(): void }) => r.abort());
  await card("Asha").click();
  await teacher.getByText("Not saved.").waitFor();
  await card("Asha").getByText("Present").waitFor();
  await check(teacher, "13-attendance-save-error");
  await teacher.unroute("**/api/attendance");
  step("one tap toggles green/red, saves, survives reload, and reverts if saving fails");

  // ---- Gradebook
  await go(teacher, "/gradebook");
  await check(teacher, "14-gradebook-empty");
  await teacher.getByRole("link", { name: "Create an assessment" }).click();
  await teacher.getByLabel("Subject").fill("Mathematics");
  await teacher.getByLabel("Title").fill("Unit test 1");
  await teacher.getByLabel("Maximum score").fill("20");
  await teacher.getByRole("button", { name: "Create and enter scores" }).click();
  await teacher.getByLabel("Asha Verma").fill("25");
  await teacher.getByText("The maximum is 20.").waitFor();
  assert.equal(await teacher.getByRole("button", { name: /Save 1 score/ }).isDisabled(), true);
  await check(teacher, "15-score-too-high");
  await teacher.getByLabel("Asha Verma").fill("18");
  await teacher.getByLabel("Dev Rao").fill("13");
  await teacher.getByRole("button", { name: "Save 2 scores" }).click();
  await teacher.getByText("Scores saved.").waitFor();
  await check(teacher, "16-scores");
  step("teacher creates an assessment and records validated scores");

  // ---- Reports
  await go(admin, "/reports");
  await admin.getByText("1 present and 1 absent, from 2 saved marks").waitFor();
  await check(admin, "17-attendance-report");
  await admin.getByRole("button", { name: "Academic" }).click();
  await admin.getByLabel("Class").selectOption({ label: "Grade 5" });
  await admin.getByText("Average of 2 scores in 1 assessment").waitFor();
  assert.deepEqual(await admin.locator(".line .figure").allTextContents(), ["77.5%", "90%", "65%"]);
  assert.equal(await admin.getByText("No scores yet").count(), 1);
  await check(admin, "18-academic-report");
  step("reports match the saved attendance and grades");

  // ---- Announcements
  await go(admin, "/announcements");
  for (const [title, audience, cls] of [["Sports day on Friday", "everyone", ""], ["Grade 5 museum trip", "classes", "Grade 5"], ["Nursery picnic", "classes", "Nursery A"]]) {
    await admin.getByLabel("Title").fill(title);
    await admin.getByLabel("Message").fill("Please read this carefully.");
    await admin.getByLabel("Who is this for?").selectOption(audience);
    if (cls) await admin.getByRole("group", { name: "Classes" }).getByText(cls, { exact: true }).click();
    await admin.getByRole("button", { name: "Post announcement" }).click();
    await heading(admin, title!);
  }
  await check(admin, "19-announcements");
  step("admin posts announcements");

  // ---- Parent
  const parent = await phone();
  await go(parent, "/register-parent");
  const register = async (email: string) => {
    await parent.getByLabel("School code").fill(code);
    await parent.getByLabel("Your name").fill("Nina Verma");
    await parent.getByLabel("Email").fill(email);
    await parent.getByLabel("Password").fill(PASSWORD);
    await parent.getByRole("button", { name: "Send request" }).click();
  };
  await register("unknown@example.com");
  await parent.getByText("could not match").waitFor();
  await register("parent@example.com");
  await heading(parent, "Request sent");
  await check(parent, "20-parent-request");
  await signIn(parent, "parent", code, "parent@example.com", PASSWORD);
  await parent.getByText("waiting for the school admin").waitFor();
  await go(admin, "/");
  await check(admin, "21-admin-home");
  await admin.getByText("1 parent is waiting").click();
  await admin.getByText("Linked to Asha Verma").waitFor();
  await check(admin, "22-parent-access");
  await admin.getByRole("button", { name: "Approve" }).click();
  await admin.getByText("Approved").waitFor();
  await signIn(parent, "parent", code, "parent@example.com", PASSWORD);
  await heading(parent, "Hello, Nina Verma");
  assert.equal(await parent.locator(".child").count(), 1);
  assert.deepEqual((await parent.locator(".news h3").allTextContents()).sort(), ["Grade 5 museum trip", "Sports day on Friday"]);
  await check(parent, "23-parent-home");
  await parent.locator(".child").click();
  await parent.getByText("Present on 1 of 1 marked day").waitFor();
  await parent.getByText("18 / 20").waitFor();
  await check(parent, "24-parent-child");
  const others = (await db.query("select id from schoolhub.students where name <> 'Asha Verma'")) as { id: string }[];
  for (const o of others) {
    await go(parent, `/child/${o.id}`);
    await parent.getByText("Not found.").waitFor();
  }
  await go(parent, "/students"); // no such page for parents
  await heading(parent, "Hello, Nina Verma");
  step("parent needs approval, then sees only their own child and relevant news");

  // ---- Turning a teacher off ends their live session
  await go(admin, "/teacher-access");
  await toggle.click();
  await admin.getByText("No access").waitFor();
  await teacher.getByRole("link", { name: "Home" }).click();
  await teacher.getByText("You have been signed out").waitFor();
  await signIn(teacher, "teacher", code, "rohan@example.com", PASSWORD);
  await teacher.getByText("Your access has been turned off").waitFor();
  step("disabling a teacher ends their session and blocks sign-in");

  // ---- Remaining screens
  for (const [path, name] of [["/more", "25-more"], ["/classes", "26-classes"], ["/teachers", "27-teachers"], ["/help", "28-help"], ["/subscription", "29-subscription"], ["/change-password", "30-change-password"]]) {
    await go(admin, path!);
    await check(admin, name!);
  }
  await go(admin, "/students");
  await admin.getByRole("link", { name: /Kabir Das/ }).click();
  await check(admin, "31-student");
  await admin.getByRole("button", { name: "Remove student" }).click();
  await check(admin, "32-confirm-remove");
  await admin.getByRole("button", { name: "Remove", exact: true }).click();
  await heading(admin, "Students");
  assert.equal(await admin.getByText("Kabir Das").count(), 0);
  await go(await phone(), "/forgot-password");
  step("remaining admin screens load and removal asks first");

  // ---- PWA
  await admin.evaluate(() => navigator.serviceWorker.ready);
  await admin.reload();
  await admin.waitForFunction(() => navigator.serviceWorker.controller);
  await admin.reload();
  const manifest = await (await fetch(base + "/manifest.webmanifest")).json();
  assert.equal(manifest.display, "standalone");
  for (const i of manifest.icons) assert.equal((await fetch(base + i.src)).status, 200);
  const cdp = await admin.context().newCDPSession(admin);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  // Playwright contexts are incognito, which is the only reason Chromium should object here.
  assert.deepEqual(installabilityErrors.map((e: { errorId: string }) => e.errorId).filter((e: string) => e !== "in-incognito"), []);
  await admin.context().setOffline(true);
  await admin.reload();
  await admin.getByText("You appear to be offline").waitFor();
  await check(admin, "33-offline");
  const cached = await admin.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
  assert.equal(cached.some((u: string) => u.includes("/api")), false);
  step("installable as a PWA, opens offline, and never caches school records");
} catch (e) {
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/fail-${i}.png` }).catch(() => {});
  problems.push(String((e as Error).stack));
}

await browser.close();
server.close();
await db.close();
if (problems.length) { console.error("\nProblems:\n" + [...new Set(problems)].join("\n")); process.exit(1); }
console.log("All browser checks passed.");
