/*
 * Real browser + production Next.js routes + local fake Groq HTTP service.
 * No API keys or external model calls. Run npm run build first.
 * Install browser once: npx playwright install chromium
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import process from "node:process";
import { readFile } from "node:fs/promises";

const source = "Build an online shopping website. Customers can browse products and pay online. Budget is not decided.";
const answer = "Razorpay is the payment provider.";
const hospitalSource = [
  "I want an Android application for hospital appointment booking.",
  "Patients should register, search for doctors, book appointments",
  "and receive reminders. Doctors should manage their availability.",
  "The budget is ₹80,000 and the deadline is 45 days.",
  "I haven't decided the payment system or notification method.",
].join("\n");
const hospitalActions = [
  ["Patients should register", "Patients should register", "Functional"],
  ["Patients should search for doctors", "search for doctors", "Functional"],
  ["Patients should book appointments", "book appointments", "Functional"],
  ["Patients should receive reminders", "receive reminders", "Functional"],
  ["Doctors should manage their availability", "Doctors should manage their availability.", "Non-functional"],
];
const hospitalGaps = ["Payment system selection", "Payment gateway choice", "Notification method for reminders", "Appointment reminder channel", "App-store release process", "Google Play Store submission"];
const hospitalQuestions = ["Which payment system should be integrated, if any?", "Which payment gateway is preferred?", "What notification method should be used for appointment reminders (push, SMS, email, etc.)?", "Which appointment reminder channel should be used?", "Who will be responsible for the Google Play Store submission and what assets are available?", "What should be agreed for app-store release process?"];
let providerCalls = 0;
const provider = createServer(async (req, res) => {
  if (req.url !== "/openai/v1/chat/completions") { res.writeHead(404); res.end(); return; }
  let body = "";
  for await (const chunk of req) body += chunk;
  const input = JSON.parse(body);
  providerCalls++;
  res.setHeader("Content-Type", "application/json");
  // Model-shaped error verifies the real Groq SDK / server retry path.
  if (providerCalls === 1) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: { message: "Failed to generate JSON", code: "json_validate_failed", failed_generation: "DO_NOT_EXPOSE_TEST_PAYLOAD" } }));
    return;
  }
  const hospital = input.messages.some((message) => typeof message.content === "string" && message.content.includes("hospital appointment booking"));
  const brief = hospital ? {
    projectTitle: "Hospital Appointment Booking Android App",
    projectSummary: "An Android booking application.",
    confirmedRequirements: hospitalActions.map(([requirement, evidenceQuote, category], i) => ({ id: `hospital-r${i}`, requirement, evidenceQuote, category })),
    unclearWording: [], deliverables: [],
    missingInformation: hospitalGaps.map((topic, i) => ({ id: `hospital-gap${i}`, topic, whyItMatters: "Scope needs a decision.", suggestedDecision: "Ask the client.", priority: "high" })),
    clientQuestions: hospitalQuestions.map((question, i) => ({ id: `hospital-q${i}`, question, rationale: "Scope needs a decision.", category: "Scope", priority: "high" })),
  } : {
    projectTitle: "Shopping Website Smoke Test",
    projectSummary: "A website for browsing products and online payments.",
    confirmedRequirements: [
      { id: "r1", requirement: "Customers can browse products and pay online.", category: "Functional", evidenceQuote: "Customers can browse products and pay online." },
    ],
    unclearWording: [],
    missingInformation: [],
    deliverables: [
      { id: "d1", title: "Shopping website", description: "Build the requested shopping website.", evidenceQuote: "Build an online shopping website." }
    ],
    clientQuestions: [],
  };
  const messages = Array.isArray(input.messages) ? input.messages : [];
  assert(messages.length >= 2);
  res.end(JSON.stringify({ id: "mock-1", object: "chat.completion", created: 1, model: "mock-model", choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(brief) }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } }));
});
provider.listen(0, "127.0.0.1");
await once(provider, "listening");
const portProbe = createServer();
portProbe.listen(0, "127.0.0.1");
await once(portProbe, "listening");
const appPort = portProbe.address().port;
await new Promise((resolve) => portProbe.close(resolve));
const url = `http://127.0.0.1:${appPort}`;
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(appPort)], {
  env: { ...process.env, GROQ_API_KEY: "mock-only-not-a-secret", GROQ_BASE_URL: `http://127.0.0.1:${provider.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
next.stdout.on("data", (data) => logs += data);
next.stderr.on("data", (data) => logs += data);
let browser;
try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url)).ok) break; } catch {}
    if (i === 79) throw new Error("Next.js did not start. Run npm run build first.\n" + logs);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const malformed = await fetch(url+"/api/analyze", { method: "POST", body: "{" });
  assert.equal(malformed.status, 400);
  const invalid = await fetch(url+"/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectRequest: "short" }) });
  assert.equal(invalid.status, 400);
  const oversize = await fetch(url+"/api/analyze", { method: "POST", body: "x".repeat(121000) });
  assert.equal(oversize.status, 413);
  console.log("PASS API rejects malformed JSON, short input and oversized body.");

  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  await page.goto(url);
  const input = page.locator("#project-request-input");
  const generate = page.getByRole("button", { name: "Generate Project Brief" });
  assert.equal(await generate.isDisabled(), true);
  await input.fill("short");
  await generate.click();
  await page.getByText("Please enter at least 20 characters", { exact: false }).waitFor();
  await input.fill(source);
  const started = Date.now();
  await generate.click();
  await page.getByRole("button", { name: "Review brief", exact: true }).waitFor({ timeout: 20000 });
  assert.equal(providerCalls, 2);
  console.log("PASS empty and short states; provider-native 400 recovered automatically by the real route.");
  await page.getByRole("button", { name: "Review brief", exact: true }).click();
  await page.getByRole("tab", { name: /^Questions/ }).first().click();
  // Locate the actual question by textarea value, not text content.
  const question = page.locator('textarea[aria-label^="Edit question"]');
  const values = await question.evaluateAll((nodes) => nodes.map((node) => node.value));
  const index = values.findIndex((value) => /payment provider|payment gateway/i.test(value));
  assert(index >= 0, "Payment question must be visible");
  // Ancestor contains question, answer box and action.
  const box = page.locator("textarea[placeholder='Enter what the client actually confirmed…']").nth(index);
  await box.fill("yes");
  await page.getByRole("button", { name: "Confirm answer & update brief" }).nth(index).click();
  await page.getByText("This answer does not fully resolve the question.", { exact: false }).waitFor();
  assert.equal(await box.inputValue(), "yes");
  assert.equal(providerCalls, 2, "An incomplete answer must not call the AI");
  assert.equal(await question.evaluateAll((nodes) => nodes.some((node) => /payment provider|payment gateway/i.test(node.value))), true);
  console.log("PASS incomplete answer is rejected and the decision stays open.");
  await box.fill(answer);
  await page.getByRole("button", { name: "Confirm answer & update brief" }).nth(index).click();
  await page.waitForFunction(() => ![...document.querySelectorAll('textarea[aria-label^="Edit question"]')].some((el) => /payment provider|payment gateway/i.test(el.value)));
  assert.equal(providerCalls, 2, "Live sync must not call AI");
  await page.getByRole("tab", { name: /^Confirmed/ }).first().click();
  await page.getByText("Added by you · Client clarification", { exact: true }).waitFor();
  await page.getByRole("tab", { name: /^Deliverables/ }).first().click();
  await page.getByText("Clarified scope decisions", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Copy Complete Brief", exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert(copied.includes(answer) && copied.includes("Added by you") && copied.includes("Clarified scope decisions"));
  assert(Date.now() - started < 120000);
  console.log("PASS live answer, question removal, confirmed provenance, scope checklist and real clipboard export.");
  await page.reload();
  await page.getByRole("button", { name: "Review brief", exact: true }).waitFor();
  await page.getByRole("button", { name: "Review brief", exact: true }).click();
  await page.getByText("Added by you · Client clarification", { exact: true }).waitFor();
  await page.getByRole("tab", { name: /^Questions/ }).first().click();
  assert.equal(await page.locator('textarea[aria-label^="Edit question"]').evaluateAll((nodes) => nodes.some((node) => /payment provider|payment gateway/i.test(node.value))), false);
  console.log("PASS refresh restores resolved answers without reopening the question.");
  await page.getByRole("button", { name: "Dependency map", exact: true }).click();
  await page.getByRole("img", { name: "Suggested requirement dependency graph" }).waitFor();
  assert((await page.locator("[data-dependency-node]").count()) > 0);
  assert.equal(await page.locator("[data-dependency-edge]").count(), 0);
  await page.getByText("No dependency relationships inferred.", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Export center", exact: true }).click();
  const downloadWait = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown", exact: true }).click();
  const download = await downloadWait;
  assert((await readFile(await download.path(), "utf8")).includes(answer));
  console.log("PASS downloadable Markdown contains the confirmed answer.");
  await page.locator('input[type="file"]').setInputFiles({ name: "client-request.txt", mimeType: "text/plain", buffer: Buffer.from(source) });
  await page.waitForFunction((expected) => document.querySelector("#project-request-input").value === expected, source);
  console.log("PASS TXT document import into source input.");
  await page.getByRole("button", { name: "Brief analysis", exact: true }).click();
  await page.getByRole("tab", { name: /^Questions/ }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
  assert.equal(overflow, false, "Mobile page must not overflow horizontally");
  assert.deepEqual(pageErrors, []);
  console.log("PASS 390px mobile viewport, no browser runtime errors.");
  await context.close();

  // The actual recording's provider-shaped errors are replayed through the
  // production route and then checked in the browser. No real model call.
  const hospitalContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const hospitalPage = await hospitalContext.newPage();
  hospitalPage.on("pageerror", (error) => pageErrors.push(String(error)));
  await hospitalPage.goto(url);
  await hospitalPage.locator("#project-request-input").fill(hospitalSource);
  await hospitalPage.getByRole("button", { name: "Generate Project Brief" }).click();
  await hospitalPage.getByRole("button", { name: "Review brief", exact: true }).waitFor({ timeout: 20000 });
  await hospitalPage.getByRole("button", { name: "Semantic verification", exact: true }).click();
  await hospitalPage.getByText("Budget: ₹80,000", { exact: true }).waitFor();
  await hospitalPage.getByText("Deadline: 45 days", { exact: true }).waitFor();
  assert.equal(await hospitalPage.getByText("Budget: rs,", { exact: true }).count(), 0);
  for (const [requirement] of hospitalActions) {
    const item = hospitalPage.getByRole("button").filter({ hasText: requirement }).first();
    await item.waitFor();
    assert((await item.innerText()).includes("verified"));
    assert((await item.innerText()).includes("Functional"));
    assert(!(await item.innerText()).includes("Assumption"));
  }
  await hospitalPage.getByRole("button", { name: "Brief analysis", exact: true }).click();
  await hospitalPage.getByRole("tab", { name: /^Questions/ }).first().click();
  const allQuestions = await hospitalPage.locator('textarea[aria-label^="Edit question"]').evaluateAll((nodes) => nodes.map((item) => item.value));
  assert.equal(allQuestions.filter((q) => /payment (?:system|gateway|provider)/i.test(q)).length, 1);
  assert.equal(allQuestions.filter((q) => /notification method|reminder channel/i.test(q)).length, 1);
  assert.equal(allQuestions.filter((q) => /google play store submission|app-store release/i.test(q)).length, 1);
  await hospitalPage.getByRole("button", { name: "Dependency map", exact: true }).click();
  const graph = hospitalPage.getByRole("img", { name: "Suggested requirement dependency graph" });
  await graph.waitFor();
  assert.equal(await hospitalPage.locator("[data-dependency-node]").count(), 5);
  assert.equal(await hospitalPage.locator("[data-dependency-edge]").count(), 3);
  await hospitalPage.getByText("Graph validation: no circular dependency or invalid reference detected.", { exact: true }).waitFor();
  await hospitalPage.locator("[data-dependency-node]").filter({ has: hospitalPage.locator("title", { hasText: "Patients should book appointments" }) }).click();
  assert(await hospitalPage.getByText("may depend on", { exact: false }).count() >= 3);
  const group = graph.locator("g[transform]");
  const initialTransform = await group.getAttribute("transform");
  await hospitalPage.getByRole("button", { name: "Zoom in", exact: true }).click();
  assert.notEqual(await group.getAttribute("transform"), initialTransform);
  await hospitalPage.getByRole("button", { name: "Pan right", exact: true }).click();
  await hospitalPage.getByRole("button", { name: "Reset", exact: true }).click();
  assert.equal(await group.getAttribute("transform"), initialTransform);
  if (process.env.DEPENDENCY_SCREENSHOT) await graph.screenshot({ path: process.env.DEPENDENCY_SCREENSHOT });
  await hospitalPage.setViewportSize({ width: 390, height: 844 });
  assert.equal(await hospitalPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2), false);
  await hospitalPage.reload();
  await hospitalPage.getByRole("button", { name: "Dependency map", exact: true }).click();
  assert.equal(await hospitalPage.locator("[data-dependency-edge]").count(), 3);
  assert.deepEqual(pageErrors, []);
  console.log("PASS recorded hospital case: coordinated actions verified, clinician scheduling functional, exact budget/deadline, no duplicate questions.");
  console.log("PASS dependency map: standalone nodes, 5 hospital nodes, 3 suggested edges, zoom/pan/reset, mobile layout, refresh.");
  await hospitalContext.close();
} catch (error) {
  console.error(error);
  console.error(logs);
  process.exitCode = 1;
} finally {
  await browser?.close();
  next.kill();
  provider.closeAllConnections();
  await new Promise((resolve) => provider.close(resolve));
}
