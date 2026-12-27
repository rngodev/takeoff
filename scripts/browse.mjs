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
//   { "notSee": "[data-signed-in-as]" }         check no element matches (containing text)
//   { "fill": "input[name=email]", "value": "a@b.co" }  set a form field
//   { "reload": true }                          reload the page
//   { "session": {...} }                        act as the user with this session
//                                               cookie; `null` signs the browser out
//   { "printSession": {"user": "..."} }         print {"session": cookie, ...fields}
//                                               as one JSON line
//   { "api": "/api/takes/abc", "method": "PUT", "body": {...},
//     "status": 200, "save": "before" }         fetch from the page, with its
//                                               cookies; check the status, keep the JSON
//                                               (a path can be a list of parts,
//                                               joined, e.g. ["/api/pundits/", "$slug"])
//   { "read": "[data-stat=agree]", "save": "ui" }  keep an element's text (a
//                                               number, when it reads as one),
//                                               or with "attr", that attribute
//   { "expect": "$after.take.stats.agree", "equals": "$before.take.stats.agree",
//     "plus": 1 }                               compare two values
//   { "pages": "[data-pundits-page]", "rows": "tr[data-pundit]",
//     "next": "[data-page-link=next]" }         walk a paginated list: on each page,
//                                               collect every row's data-*
//                                               attributes, then click `next`
//                                               until it's gone; print
//                                               {"pages": n, "rows": [...]} as
//                                               one JSON line. The `pages`
//                                               element's attributes must
//                                               change from page to page.
//   { "fields": true }                          print what the page shows as
//                                               {"path": ..., "fields": {...}}, one
//                                               JSON line: each [data-field]
//                                               element's data-value, or its text.
//                                               A field the page doesn't show is
//                                               left out.
//
// A value that starts with `$` names something kept by `save`, followed by a
// path into it. `expect` and `equals` take either kind of value.
//
// `"session"` on the action restores a session before the first step.
// `"allow": [404]` on the action ignores responses with those statuses, for
// pages that are expected to show a not-found state.
//
// Example: node scripts/browse.mjs '{"steps":[{"goto":"/"},{"see":"h1"}]}'

import puppeteer from "puppeteer-core";

/**
 * @typedef {{ name: string, value: string }} Session
 * @typedef {{ goto: string }} GotoStep
 * @typedef {{ see: string, text?: string }} SeeStep
 * @typedef {{ click: string, text?: string }} ClickStep
 * @typedef {{ path: string }} PathStep
 * @typedef {{ pathStartsWith: string }} PathStartsWithStep
 * @typedef {{ count: string }} CountStep
 * @typedef {{ notSee: string, text?: string }} NotSeeStep
 * @typedef {{ fill: string, value: string | number }} FillStep
 * @typedef {{ reload: true }} ReloadStep
 * @typedef {{ session: Session | null }} SessionStep
 * @typedef {{ printSession: Record<string, unknown> }} PrintSessionStep
 * @typedef {{ api: string | unknown[], method?: string, body?: unknown,
 *   status?: number, save?: string }} ApiStep
 * @typedef {{ read: string, save: string, attr?: string }} ReadStep
 * @typedef {{ expect: unknown, equals: unknown, plus?: number }} ExpectStep
 * @typedef {{ pages: string, rows: string, next: string }} PagesStep
 * @typedef {{ fields: true }} FieldsStep
 * @typedef {GotoStep | SeeStep | ClickStep | PathStep | PathStartsWithStep
 *   | CountStep | NotSeeStep | FillStep | ReloadStep | SessionStep
 *   | PrintSessionStep | ApiStep | ReadStep | ExpectStep | PagesStep
 *   | FieldsStep} Step
 * @typedef {{ steps: Step[], session?: Session, allow?: number[] }} Action
 */

const baseUrl = process.env.API_BASE_URL ?? "http://localhost:5173";
const cdpUrl = process.env.CDP_URL ?? "ws://127.0.0.1:9222";
const timeout = Number(process.env.BROWSE_TIMEOUT_MS ?? 15000);

/** @type {Action} */
const action = JSON.parse(process.argv[2] ?? (await readStdin()));
const allowed = new Set(action.allow ?? []);
/** @type {Record<string, unknown>} */
const saved = {};
/** @type {Set<string>} */
const problems = new Set();
// Closing the page cancels requests still in flight; those aren't failures.
let finished = false;
const report = (/** @type {string} */ problem) =>
  finished || problems.add(problem);
const log = (/** @type {string} */ line) => console.log(line);

const browser = await puppeteer.connect({ browserWSEndpoint: cdpUrl });
const context = await browser.createBrowserContext();
const page = await context.newPage();
page.setDefaultTimeout(timeout);

page.on("pageerror", (error) =>
  report(
    `page error: ${error instanceof Error ? error.message : String(error)}`,
  ),
);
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
  if (action.session) await useSession(action.session);
  for (const step of action.steps) {
    await run(step);
  }
} catch (error) {
  problems.add(error instanceof Error ? error.message : String(error));
}

finished = true;
await page.close().catch(() => {});
await context.close().catch(() => {});
await browser.disconnect();

if (problems.size > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

/** @param {Step} step */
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
  } else if ("notSee" in step) {
    const present = await page.evaluate(
      (selector, text) =>
        [...document.querySelectorAll(selector)].some(
          (element) => text == null || element.textContent.includes(text),
        ),
      step.notSee,
      step.text ?? null,
    );
    if (present) {
      throw new Error(
        `not see ${describe(step.notSee, step.text)}: found at ${page.url()}`,
      );
    }
    log(`didn't see ${describe(step.notSee, step.text)}`);
  } else if ("fill" in step) {
    const handle = await find(step.fill, null, `fill ${step.fill}`);
    await handle.evaluate((element, value) => {
      /** @type {HTMLInputElement} */ (element).value = value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }, String(step.value));
    log(`filled ${step.fill}`);
  } else if ("reload" in step) {
    const response = await page.reload({ waitUntil: "load" });
    log(`reload: ${response?.status() ?? "no response"}`);
  } else if ("session" in step) {
    await useSession(step.session);
  } else if ("printSession" in step) {
    const cookie = (await page.cookies()).find((c) =>
      c.name.endsWith("better-auth.session_token"),
    );
    if (!cookie) throw new Error(`print session: no session cookie`);
    log(
      JSON.stringify({
        ...step.printSession,
        session: { name: cookie.name, value: cookie.value },
      }),
    );
  } else if ("api" in step) {
    const method = step.method ?? "GET";
    const path = Array.isArray(step.api)
      ? step.api
          .map((/** @type {unknown} */ part) => String(value(part)))
          .join("")
      : step.api;
    const result = await page.evaluate(
      async (path, method, body) => {
        const response = await fetch(path, {
          method,
          headers: body ? { "Content-Type": "application/json" } : {},
          body: body ? JSON.stringify(body) : undefined,
        });
        const text = await response.text();
        return { status: response.status, text };
      },
      path,
      method,
      step.body ?? null,
    );
    const expected = step.status ?? 200;
    if (result.status !== expected) {
      throw new Error(
        `${method} ${path}: expected ${expected}, got ${result.status} ${result.text}`,
      );
    }
    if (step.save)
      saved[step.save] = result.text ? JSON.parse(result.text) : null;
    log(`${method} ${path}: ${result.status}`);
  } else if ("read" in step) {
    const handle = await find(step.read, null, `read ${step.read}`);
    const text = (
      await handle.evaluate(
        (element, attr) =>
          (attr ? element.getAttribute(attr) : element.textContent) ?? "",
        step.attr ?? null,
      )
    ).trim();
    const number = Number(text.replaceAll(",", ""));
    saved[step.save] = text !== "" && !Number.isNaN(number) ? number : text;
    log(`read ${step.read}${step.attr ? ` ${step.attr}` : ""}: ${text}`);
  } else if ("expect" in step) {
    const actual = value(step.expect);
    const label = `${step.expect} == ${typeof step.equals === "string" ? step.equals : JSON.stringify(step.equals)}${step.plus == null ? "" : ` + ${step.plus}`}`;
    const base = value(step.equals);
    if (step.plus != null && typeof base !== "number") {
      throw new Error(
        `expect ${label}: ${JSON.stringify(base)} isn't a number`,
      );
    }
    const expected = step.plus == null ? base : Number(base) + step.plus;
    if (canonical(actual) !== canonical(expected)) {
      throw new Error(
        `expect ${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
      );
    }
    log(`expect ${label}: ${JSON.stringify(actual)}`);
  } else if ("pages" in step) {
    /** @type {Record<string, string | undefined>[]} */
    const rows = [];
    /** @type {string | null} */
    let previous = null;
    for (let pages = 1; ; pages++) {
      if (pages > 1000) throw new Error(`pages: gave up after 1000 pages`);
      // Wait for a page element unlike the last page's, so rows from the
      // previous page aren't read again while the next one loads.
      /** @type {string | null} */
      const marker = await page
        .waitForFunction(
          (
            /** @type {string} */ selector,
            /** @type {string | null} */ previous,
          ) => {
            const element = document.querySelector(selector);
            if (!element) return null;
            const marker = element
              .getAttributeNames()
              .map((name) => `${name}=${element.getAttribute(name)}`)
              .join(" ");
            return marker !== previous ? marker : null;
          },
          {},
          step.pages,
          previous,
        )
        .then((handle) => handle.jsonValue())
        .catch(() => {
          throw new Error(`pages: page ${pages} not found at ${page.url()}`);
        });
      previous = marker;
      rows.push(
        ...(await page.$$eval(step.rows, (elements) =>
          elements.map((element) => ({
            .../** @type {HTMLElement} */ (element).dataset,
          })),
        )),
      );
      const next = await page.$(step.next);
      if (!next) {
        log(JSON.stringify({ pages, rows }));
        break;
      }
      await next.evaluate((element) =>
        /** @type {HTMLElement} */ (element).click(),
      );
    }
  } else if ("fields" in step) {
    const shown = await page.evaluate(() => ({
      path: location.pathname,
      fields: Object.fromEntries(
        [...document.querySelectorAll("[data-field]")].map((element) => [
          element.getAttribute("data-field"),
          element.getAttribute("data-value") ?? element.textContent ?? "",
        ]),
      ),
    }));
    log(JSON.stringify(shown));
  } else {
    throw new Error(`unknown step: ${JSON.stringify(step)}`);
  }
}

// Waits for the first element matching `selector` whose text contains `text`
// (or the first match, without `text`), and returns it.
/**
 * @param {string} selector
 * @param {string | null | undefined} text
 * @param {string} label
 * @returns {Promise<import("puppeteer-core").ElementHandle<HTMLElement>>}
 */
async function find(selector, text, label) {
  /** @type {import("puppeteer-core").ElementHandle<HTMLElement> | null} */
  let element;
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
    element =
      /** @type {import("puppeteer-core").ElementHandle<HTMLElement> | null} */ (
        handle.asElement()
      );
  } catch {
    throw new Error(`${label}: not found at ${page.url()}`);
  }
  if (!element) throw new Error(`${label}: not an element at ${page.url()}`);
  return element;
}

// Acts as the user whose session cookie this is, or signs the browser out
// when it's null. Restoring a session cookie skips signing in again.
/** @param {Session | null} session */
async function useSession(session) {
  const cookies = await page.cookies();
  const current = cookies.filter((c) =>
    c.name.endsWith("better-auth.session_token"),
  );
  if (current.length > 0) await page.deleteCookie(...current);
  if (session) {
    await page.setCookie({
      name: session.name,
      value: session.value,
      url: baseUrl,
      path: "/",
      httpOnly: true,
      secure: baseUrl.startsWith("https:"),
      sameSite: "Lax",
    });
    log("session restored");
  } else {
    log("session cleared");
  }
}

// A literal, or something kept by `save` when it starts with `$`, e.g.
// `$after.take.stats.agree`.
/**
 * @param {unknown} reference
 * @returns {unknown}
 */
function value(reference) {
  if (typeof reference !== "string" || !reference.startsWith("$")) {
    return reference;
  }
  const [name, ...path] = reference.slice(1).split(".");
  if (!(name in saved)) throw new Error(`nothing saved as ${name}`);
  return path.reduce(
    (/** @type {unknown} */ object, key) =>
      object != null && typeof object === "object"
        ? /** @type {Record<string, unknown>} */ (object)[key]
        : undefined,
    saved[name],
  );
}

// JSON with object keys sorted, so equal values compare equal whatever order
// their keys came in.
/** @param {unknown} value */
function canonical(value) {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
}

/**
 * @param {string} selector
 * @param {string | null | undefined} text
 */
function describe(selector, text) {
  return text == null ? selector : `${selector} "${text}"`;
}

async function readStdin() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  return input;
}
