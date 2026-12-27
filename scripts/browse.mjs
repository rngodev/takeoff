// Runs one browser action for rngo's `browser` channel.
//
// Reads a JSON action from its first argument (or stdin), drives Lightpanda (or any CDP browser at
// CDP_URL) against API_BASE_URL, and exits non-zero if any step fails, the
// page throws, logs a console error, or a request fails. rngo records stdout
// lines as info outputs and stderr lines as error outputs on the input.
//
// An action is a list of steps, run in order:
//
//   { "goto": "/takes/abc" }                    open a path
//   { "see": "h1", "text": "All rookies ..." }  wait for an element (containing text)
//   { "click": "tbody a", "text": "Josh" }      click an element (containing text)
//   { "path": "/" }                             wait for the URL path
//   { "pathStartsWith": "/takes/" }             wait for a URL path with this prefix
//   { "count": "tbody tr" }                     print how many elements match
//
// `"allow": [404]` on the action ignores responses with those statuses, for
// pages that are expected to show a not-found state.
//
// Example: node scripts/browse.mjs '{"steps":[{"goto":"/"},{"see":"h1"}]}'

import puppeteer from "puppeteer-core";

const baseUrl = process.env.API_BASE_URL ?? "http://localhost:5173";
const cdpUrl = process.env.CDP_URL ?? "ws://127.0.0.1:9222";
const timeout = Number(process.env.BROWSE_TIMEOUT_MS ?? 15000);

const action = JSON.parse(process.argv[2] ?? (await readStdin()));
const allowed = new Set(action.allow ?? []);
const problems = new Set();
// Closing the page cancels requests still in flight; those aren't failures.
let finished = false;
const report = (problem) => finished || problems.add(problem);
const log = (line) => console.log(line);

const browser = await puppeteer.connect({ browserWSEndpoint: cdpUrl });
const context = await browser.createBrowserContext();
const page = await context.newPage();
page.setDefaultTimeout(timeout);

page.on("pageerror", (error) => report(`page error: ${error.message}`));
page.on("console", (message) => {
  const allowedStatus = [...allowed].some((status) =>
    message.text().includes(`status of ${status}`),
  );
  if (message.type() === "error" && !allowedStatus) {
    report(`console error: ${message.text()}`);
  }
});
page.on("requestfailed", (request) => {
  // A cancelled request (Lightpanda reports these as "Shutdown", sometimes on
  // the next connection) isn't a server failure. Server errors still show up
  // as HTTP statuses below, and missing content as a failed step.
  const reason = request.failure()?.errorText;
  if (reason === "Shutdown" || reason === "net::ERR_ABORTED") return;
  report(
    `request failed: ${request.method()} ${request.url()} (${request.failure()?.errorText})`,
  );
});
page.on("response", (response) => {
  if (response.status() >= 400 && !allowed.has(response.status())) {
    report(
      `HTTP ${response.status()}: ${response.request().method()} ${response.url()}`,
    );
  }
});

try {
  for (const step of action.steps) {
    await run(step);
  }
} catch (error) {
  problems.add(error.message);
}

finished = true;
await page.close().catch(() => {});
await context.close().catch(() => {});
await browser.disconnect();

if (problems.size > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

async function run(step) {
  if ("goto" in step) {
    const url = new URL(step.goto, baseUrl).toString();
    const response = await page.goto(url, { waitUntil: "load" });
    log(`goto ${step.goto}: ${response?.status() ?? "no response"}`);
  } else if ("see" in step) {
    await find(step.see, step.text, `see ${describe(step.see, step.text)}`);
    log(`saw ${describe(step.see, step.text)}`);
  } else if ("click" in step) {
    const handle = await find(
      step.click,
      step.text,
      `click ${describe(step.click, step.text)}`,
    );
    // A DOM click rather than a mouse click at the element's coordinates:
    // Lightpanda doesn't lay pages out, so elements have no reliable box.
    await handle.evaluate((element) => element.click());
    log(`clicked ${describe(step.click, step.text)}`);
  } else if ("path" in step) {
    await page
      .waitForFunction((path) => location.pathname === path, {}, step.path)
      .catch(async () => {
        const actual = await page.evaluate(() => location.pathname);
        throw new Error(`expected path ${step.path}, got ${actual}`);
      });
    log(`at ${step.path}`);
  } else if ("pathStartsWith" in step) {
    await page
      .waitForFunction(
        (prefix) => location.pathname.startsWith(prefix),
        {},
        step.pathStartsWith,
      )
      .catch(async () => {
        const actual = await page.evaluate(() => location.pathname);
        throw new Error(
          `expected a path under ${step.pathStartsWith}, got ${actual}`,
        );
      });
    log(`at ${await page.evaluate(() => location.pathname)}`);
  } else if ("count" in step) {
    const count = await page.$$eval(step.count, (elements) => elements.length);
    log(`count ${step.count}: ${count}`);
  } else {
    throw new Error(`unknown step: ${JSON.stringify(step)}`);
  }
}

// Waits for the first element matching `selector` whose text contains `text`
// (or the first match, without `text`), and returns it.
async function find(selector, text, label) {
  try {
    const handle = await page.waitForFunction(
      (selector, text) =>
        [...document.querySelectorAll(selector)].find(
          (element) => text == null || element.textContent.includes(text),
        ),
      {},
      selector,
      text ?? null,
    );
    return handle.asElement();
  } catch {
    throw new Error(`${label}: not found at ${page.url()}`);
  }
}

function describe(selector, text) {
  return text == null ? selector : `${selector} "${text}"`;
}

async function readStdin() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  return input;
}
