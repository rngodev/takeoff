import { Hono } from "hono";
import { cors } from "hono/cors";
import * as Sentry from "@sentry/cloudflare";
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import { createAuth } from "./auth";
import { createDb } from "./db";
import {
  takes,
  pundits,
  resolutions,
  positions,
  boosts,
  punditFollows,
} from "../db/schema";

type Bindings = CloudflareBindings;

const app = new Hono<{ Bindings: Bindings }>();

type Db = ReturnType<typeof createDb>;

// The signed-in user's ID, or null when the request has no valid session.
async function viewerId(c: { env: Bindings; req: { raw: Request } }) {
  const session = await createAuth(c.env).api.getSession({
    headers: c.req.raw.headers,
  });
  return session?.user.id ?? null;
}

function newId() {
  return crypto.randomUUID().replaceAll("-", "");
}

async function activeTakeId(db: Db, slug: string) {
  const [row] = await db
    .select({ id: takes.id })
    .from(takes)
    .innerJoin(pundits, eq(takes.punditId, pundits.id))
    .where(
      and(
        eq(takes.slug, slug),
        isNull(takes.deletedAt),
        isNull(pundits.deletedAt),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

async function activePunditId(db: Db, slug: string) {
  const [row] = await db
    .select({ id: pundits.id })
    .from(pundits)
    .where(and(eq(pundits.slug, slug), isNull(pundits.deletedAt)))
    .limit(1);
  return row?.id ?? null;
}

app.use("/api/*", async (c, next) => {
  const corsMiddleware = cors({
    origin: c.env.BETTER_AUTH_URL,
    allowHeaders: ["Content-Type", "Authorization", "User-Agent"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    exposeHeaders: ["Content-Length"],
    maxAge: 600,
    credentials: true,
  });
  return corsMiddleware(c, next);
});

// Drizzle wraps driver errors ("Failed query: ..."), so log the cause too
app.onError((err, c) => {
  console.error(err, err.cause);
  return c.text("Internal Server Error", 500);
});

app.on(["GET", "POST"], "/api/auth/*", (c) => {
  return createAuth(c.env).handler(c.req.raw);
});

app.get("/api/health", (c) => c.json({ status: "ok" }));

const TAKES_PER_PAGE = 50;
const HOME_PUNDITS = 20;

// Takes whose pundit isn't deleted either.
const activeTakes = and(isNull(takes.deletedAt), isNull(pundits.deletedAt));

// Takes with their pundit and verdict, newest first, ties broken by id so
// every take lands on exactly one page.
function takesNewestFirst(db: ReturnType<typeof createDb>) {
  return db
    .select({
      id: takes.id,
      slug: takes.slug,
      headline: takes.headline,
      kind: takes.kind,
      statedAt: takes.statedAt,
      punditId: pundits.id,
      punditSlug: pundits.slug,
      punditName: pundits.name,
      punditImage: pundits.image,
      resolutionOutcome: resolutions.outcome,
    })
    .from(takes)
    .innerJoin(pundits, eq(takes.punditId, pundits.id))
    .leftJoin(
      resolutions,
      and(eq(resolutions.takeId, takes.id), isNull(resolutions.deletedAt)),
    )
    .where(activeTakes)
    .orderBy(desc(takes.statedAt), desc(takes.id));
}

// The home page: the latest page of takes, up to 20 of their pundits (in the
// order of each one's newest take), and numbers that count every take.
app.get("/api/home", async (c) => {
  const db = createDb(c.env);
  const [latest, [stats]] = await Promise.all([
    takesNewestFirst(db).limit(TAKES_PER_PAGE),
    db
      .select({
        total: count(),
        correct: count(
          sql`case when ${resolutions.outcome} = 'correct' then 1 end`,
        ),
        pending: count(sql`case when ${resolutions.id} is null then 1 end`),
      })
      .from(takes)
      .innerJoin(pundits, eq(takes.punditId, pundits.id))
      .leftJoin(
        resolutions,
        and(eq(resolutions.takeId, takes.id), isNull(resolutions.deletedAt)),
      )
      .where(activeTakes),
  ]);
  const punditsById = new Map(
    latest.map((t) => [
      t.punditId,
      {
        id: t.punditId,
        slug: t.punditSlug,
        name: t.punditName,
        image: t.punditImage,
      },
    ]),
  );
  return c.json({
    takes: latest,
    pundits: [...punditsById.values()].slice(0, HOME_PUNDITS),
    stats: stats ?? { total: 0, correct: 0, pending: 0 },
  });
});

// Takes, newest first, 50 a page (the first without `page`), plus the page
// count.
app.get("/api/takes", async (c) => {
  const pageParam = c.req.query("page") ?? "1";
  if (!/^[1-9][0-9]{0,8}$/.test(pageParam)) {
    return c.json({ error: "page must be a positive whole number" }, 400);
  }
  const db = createDb(c.env);
  const page = Number(pageParam);
  const [rows, [totalRow]] = await Promise.all([
    takesNewestFirst(db)
      .limit(TAKES_PER_PAGE)
      .offset((page - 1) * TAKES_PER_PAGE),
    db
      .select({ total: count() })
      .from(takes)
      .innerJoin(pundits, eq(takes.punditId, pundits.id))
      .where(activeTakes),
  ]);
  const total = totalRow?.total ?? 0;
  return c.json({
    takes: rows,
    page,
    pageCount: Math.max(1, Math.ceil(total / TAKES_PER_PAGE)),
    total,
  });
});

const PUNDITS_PER_PAGE = 50;

// Pundits ranked by best record: the share of their resolved takes that were
// correct, highest first, with pundits who have nothing resolved last. Ties go
// to more resolved takes, then name, then id, so every page is stable.
// RNGO-275 replaces this ranking.
app.get("/api/pundits", async (c) => {
  const pageParam = c.req.query("page") ?? "1";
  if (!/^[1-9][0-9]{0,8}$/.test(pageParam)) {
    return c.json({ error: "page must be a positive whole number" }, 400);
  }
  const page = Number(pageParam);
  const db = createDb(c.env);
  const userId = await viewerId(c);

  const correct =
    sql<number>`count(*) filter (where ${resolutions.outcome} = 'correct')`.mapWith(
      Number,
    );
  const incorrect =
    sql<number>`count(*) filter (where ${resolutions.outcome} = 'incorrect')`.mapWith(
      Number,
    );
  const resolved = sql`count(*) filter (where ${resolutions.outcome} in ('correct', 'incorrect'))`;
  const share = sql`${correct}::float8 / nullif(${resolved}, 0)`;

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: pundits.id,
        slug: pundits.slug,
        name: pundits.name,
        image: pundits.image,
        takes: count(takes.id),
        correct,
        incorrect,
      })
      .from(pundits)
      .leftJoin(
        takes,
        and(eq(takes.punditId, pundits.id), isNull(takes.deletedAt)),
      )
      .leftJoin(
        resolutions,
        and(eq(resolutions.takeId, takes.id), isNull(resolutions.deletedAt)),
      )
      .where(isNull(pundits.deletedAt))
      .groupBy(pundits.id)
      .orderBy(
        sql`${share} desc nulls last`,
        sql`${resolved} desc`,
        asc(pundits.name),
        asc(pundits.id),
      )
      .limit(PUNDITS_PER_PAGE)
      .offset((page - 1) * PUNDITS_PER_PAGE),
    db
      .select({ total: count() })
      .from(pundits)
      .where(isNull(pundits.deletedAt)),
  ]);

  const followed = new Set<string>();
  if (userId && rows.length > 0) {
    const follows = await db
      .select({ punditId: punditFollows.punditId })
      .from(punditFollows)
      .where(
        and(
          eq(punditFollows.userId, userId),
          isNull(punditFollows.deletedAt),
          inArray(
            punditFollows.punditId,
            rows.map((r) => r.id),
          ),
        ),
      );
    for (const f of follows) followed.add(f.punditId);
  }

  const total = totalRow?.total ?? 0;
  return c.json({
    pundits: rows.map(({ id, ...pundit }) => ({
      ...pundit,
      ...(userId ? { following: followed.has(id) } : {}),
    })),
    page,
    pageCount: Math.max(1, Math.ceil(total / PUNDITS_PER_PAGE)),
    total,
  });
});

app.get("/api/pundits/:slug", async (c) => {
  const db = createDb(c.env);
  const slug = c.req.param("slug");
  const userId = await viewerId(c);

  const [pundit] = await db
    .select()
    .from(pundits)
    .where(and(eq(pundits.slug, slug), isNull(pundits.deletedAt)))
    .limit(1);

  if (!pundit) return c.json({ error: "Not found" }, 404);

  const punditTakes = await db
    .select({
      id: takes.id,
      slug: takes.slug,
      headline: takes.headline,
      kind: takes.kind,
      statedAt: takes.statedAt,
      resolutionOutcome: resolutions.outcome,
    })
    .from(takes)
    .leftJoin(
      resolutions,
      and(eq(resolutions.takeId, takes.id), isNull(resolutions.deletedAt)),
    )
    .where(and(eq(takes.punditId, pundit.id), isNull(takes.deletedAt)))
    .orderBy(desc(takes.statedAt));

  const [[followerResult], [following]] = await Promise.all([
    db
      .select({ count: countDistinct(punditFollows.userId) })
      .from(punditFollows)
      .where(
        and(
          eq(punditFollows.punditId, pundit.id),
          isNull(punditFollows.deletedAt),
        ),
      ),
    userId
      ? db
          .select({ id: punditFollows.id })
          .from(punditFollows)
          .where(
            and(
              eq(punditFollows.punditId, pundit.id),
              eq(punditFollows.userId, userId),
              isNull(punditFollows.deletedAt),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
  ]);

  const correct = punditTakes.filter(
    (t) => t.resolutionOutcome === "correct",
  ).length;
  const incorrect = punditTakes.filter(
    (t) => t.resolutionOutcome === "incorrect",
  ).length;

  return c.json({
    pundit: {
      id: pundit.id,
      slug: pundit.slug,
      name: pundit.name,
      description: pundit.description,
      image: pundit.image,
      url: pundit.url,
      stats: {
        takes: punditTakes.length,
        correct,
        incorrect,
        pending: punditTakes.filter((t) => !t.resolutionOutcome).length,
        followers: followerResult?.count ?? 0,
      },
    },
    viewer: userId ? { following: following !== undefined } : null,
    takes: punditTakes,
  });
});

app.get("/api/takes/:slug", async (c) => {
  const db = createDb(c.env);
  const slug = c.req.param("slug");
  const userId = await viewerId(c);

  const [row] = await db
    .select({
      id: takes.id,
      slug: takes.slug,
      headline: takes.headline,
      kind: takes.kind,
      statedAt: takes.statedAt,
      source: takes.source,
      punditId: pundits.id,
      punditSlug: pundits.slug,
      punditName: pundits.name,
      punditImage: pundits.image,
      resolutionOutcome: resolutions.outcome,
      resolutionNotes: resolutions.notes,
      resolutionCreatedAt: resolutions.createdAt,
    })
    .from(takes)
    .innerJoin(pundits, eq(takes.punditId, pundits.id))
    .leftJoin(
      resolutions,
      and(eq(resolutions.takeId, takes.id), isNull(resolutions.deletedAt)),
    )
    .where(
      and(
        eq(takes.slug, slug),
        isNull(takes.deletedAt),
        isNull(pundits.deletedAt),
      ),
    )
    .limit(1);

  if (!row) return c.json({ error: "Not found" }, 404);

  const [
    [agreeResult],
    [disagreeResult],
    [boostResult],
    moreTakes,
    [viewerPosition],
    [viewerBoost],
  ] = await Promise.all([
    db
      .select({ count: countDistinct(positions.userId) })
      .from(positions)
      .where(
        and(
          eq(positions.takeId, row.id),
          eq(positions.stance, "agree"),
          isNull(positions.deletedAt),
        ),
      ),
    db
      .select({ count: countDistinct(positions.userId) })
      .from(positions)
      .where(
        and(
          eq(positions.takeId, row.id),
          eq(positions.stance, "disagree"),
          isNull(positions.deletedAt),
        ),
      ),
    db
      .select({ count: countDistinct(boosts.userId) })
      .from(boosts)
      .where(and(eq(boosts.takeId, row.id), isNull(boosts.deletedAt))),
    db
      .select({
        id: takes.id,
        slug: takes.slug,
        headline: takes.headline,
        kind: takes.kind,
        statedAt: takes.statedAt,
        resolutionOutcome: resolutions.outcome,
      })
      .from(takes)
      .leftJoin(
        resolutions,
        and(eq(resolutions.takeId, takes.id), isNull(resolutions.deletedAt)),
      )
      .where(
        and(
          eq(takes.punditId, row.punditId),
          isNull(takes.deletedAt),
          ne(takes.id, row.id),
        ),
      )
      .orderBy(desc(takes.statedAt))
      .limit(5),
    userId
      ? db
          .select({ stance: positions.stance })
          .from(positions)
          .where(
            and(
              eq(positions.takeId, row.id),
              eq(positions.userId, userId),
              isNull(positions.deletedAt),
            ),
          )
          .orderBy(desc(positions.createdAt))
          .limit(1)
      : Promise.resolve([]),
    userId
      ? db
          .select({ id: boosts.id })
          .from(boosts)
          .where(
            and(
              eq(boosts.takeId, row.id),
              eq(boosts.userId, userId),
              isNull(boosts.deletedAt),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
  ]);

  return c.json({
    take: {
      id: row.id,
      slug: row.slug,
      headline: row.headline,
      kind: row.kind,
      statedAt: row.statedAt,
      source: row.source,
      pundit: {
        slug: row.punditSlug,
        name: row.punditName,
        image: row.punditImage,
      },
      resolution: row.resolutionOutcome
        ? {
            outcome: row.resolutionOutcome,
            resolvedAt: row.resolutionCreatedAt,
            notes: row.resolutionNotes,
          }
        : null,
      stats: {
        agree: agreeResult?.count ?? 0,
        disagree: disagreeResult?.count ?? 0,
        boosts: boostResult?.count ?? 0,
      },
    },
    viewer: userId
      ? {
          position: viewerPosition?.stance ?? null,
          boosted: viewerBoost !== undefined,
        }
      : null,
    moreTakes,
  });
});

// Signed-in actions. Each is idempotent: a user holds at most one active
// position, boost and follow per target, and every write first soft-deletes
// whatever the user already holds there (the backfill can seed duplicates).

app.on(["PUT", "DELETE"], "/api/takes/:slug/position", async (c) => {
  const userId = await viewerId(c);
  if (!userId) return c.json({ error: "Sign in to take a position" }, 401);

  let stance: "agree" | "disagree" | null = null;
  if (c.req.method === "PUT") {
    const body = await c.req
      .json<{ stance?: unknown }>()
      .catch(() => ({ stance: undefined }));
    if (body.stance !== "agree" && body.stance !== "disagree") {
      return c.json({ error: "stance must be agree or disagree" }, 400);
    }
    stance = body.stance;
  }

  const db = createDb(c.env);
  const takeId = await activeTakeId(db, c.req.param("slug"));
  if (!takeId) return c.json({ error: "Not found" }, 404);

  await db
    .update(positions)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(positions.takeId, takeId),
        eq(positions.userId, userId),
        isNull(positions.deletedAt),
      ),
    );
  if (stance) {
    await db.insert(positions).values({ id: newId(), userId, takeId, stance });
  }

  return c.json({ position: stance });
});

app.on(["PUT", "DELETE"], "/api/takes/:slug/boost", async (c) => {
  const userId = await viewerId(c);
  if (!userId) return c.json({ error: "Sign in to boost a take" }, 401);

  const db = createDb(c.env);
  const takeId = await activeTakeId(db, c.req.param("slug"));
  if (!takeId) return c.json({ error: "Not found" }, 404);

  await db
    .update(boosts)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(boosts.takeId, takeId),
        eq(boosts.userId, userId),
        isNull(boosts.deletedAt),
      ),
    );
  const boosted = c.req.method === "PUT";
  if (boosted) {
    await db.insert(boosts).values({ id: newId(), userId, takeId });
  }

  return c.json({ boosted });
});

app.on(["PUT", "DELETE"], "/api/pundits/:slug/follow", async (c) => {
  const userId = await viewerId(c);
  if (!userId) return c.json({ error: "Sign in to follow a pundit" }, 401);

  const db = createDb(c.env);
  const punditId = await activePunditId(db, c.req.param("slug"));
  if (!punditId) return c.json({ error: "Not found" }, 404);

  await db
    .update(punditFollows)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(punditFollows.punditId, punditId),
        eq(punditFollows.userId, userId),
        isNull(punditFollows.deletedAt),
      ),
    );
  const following = c.req.method === "PUT";
  if (following) {
    await db.insert(punditFollows).values({ id: newId(), userId, punditId });
  }

  return c.json({ following });
});

// Takeoff's pages, as src/App.tsx routes them. Keep the two in step: an
// address that matches none of these gets the app with a 404 status, and the
// app shows its not-found page.
const pages = [
  /^\/$/,
  /^\/takes$/,
  /^\/pundits$/,
  /^\/sign-in$/,
  /^\/sign-up$/,
];

// Every other GET: a page, a file the build put at the root, or not found. A
// take or pundit page whose take or pundit doesn't exist is not found too.
app.get("*", async (c) => {
  const url = new URL(c.req.url);
  if (url.pathname.startsWith("/api/"))
    return c.json({ error: "Not found" }, 404);

  // React Router ignores a trailing slash, so `/takes/` is `/takes`.
  const path = url.pathname.replace(/(.)\/$/, "$1");
  let found = pages.some((page) => page.test(path));
  const detail = path.match(/^\/(takes|pundits)\/([^/]+)$/);
  if (detail) {
    let slug: string | null = null;
    try {
      slug = decodeURIComponent(detail[2]);
    } catch {
      // A malformed %-escape names nothing.
    }
    if (slug !== null) {
      const db = createDb(c.env);
      const id =
        detail[1] === "takes"
          ? await activeTakeId(db, slug)
          : await activePunditId(db, slug);
      found = id !== null;
    }
  } else if (!found) {
    const asset = await c.env.ASSETS.fetch(c.req.raw);
    if (asset.status !== 404) return asset;
  }

  const shell = await c.env.ASSETS.fetch(new URL("/", url));
  return new Response(shell.body, {
    status: found ? 200 : 404,
    headers: shell.headers,
  });
});

export default Sentry.withSentry(
  (env: Bindings) => ({
    dsn: env.SENTRY_DSN,
    tracesSampleRate: 1.0,
    sendDefaultPii: true,
  }),
  app,
);
