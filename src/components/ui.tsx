import type { ReactNode } from "react";
import { Link, NavLink, useLocation, useSearchParams } from "react-router";
import { signOut, useSession } from "../lib/auth-client";

export type Resolution = "correct" | "incorrect" | "void";

/* ---------- formatting ---------- */

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatNumber(n: number) {
  return n.toLocaleString("en-US");
}

/* ---------- page shell ---------- */

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper font-sans text-body text-ink antialiased isolate">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}

export function Logo() {
  return (
    <Link to="/" aria-label="Homepage" className="group inline-flex flex-col">
      <span className="font-display text-[30px] leading-none font-bold tracking-tight text-paper">
        Takeoff
      </span>
      <span
        aria-hidden="true"
        className="mt-1 h-1 w-8 bg-runway transition-[width] group-hover:w-full"
      />
    </Link>
  );
}

const headerLinkBase =
  "font-display text-label uppercase text-paper underline decoration-2 underline-offset-4 transition-colors hover:decoration-runway";
const headerLink = `${headerLinkBase} decoration-transparent`;

export function SiteHeader() {
  return (
    <header className="bg-ink">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-14 items-center justify-between gap-4">
          <div className="flex items-center gap-4 sm:gap-6">
            <Logo />
            <nav aria-label="Site" className="flex items-center gap-4 sm:gap-6">
              {[
                { to: "/takes", label: "Takes" },
                { to: "/pundits", label: "Pundits" },
              ].map(({ to, label }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    `${headerLinkBase} ${isActive ? "decoration-runway" : "decoration-transparent"}`
                  }
                >
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>
          <AccountNav />
        </div>
      </div>
    </header>
  );
}

/** Who's signed in, with a way out; or a way in. */
function AccountNav() {
  const { data: session, isPending } = useSession();
  const location = useLocation();
  if (isPending) return null;

  const link = headerLink;

  if (!session) {
    const onAuthPage = ["/sign-in", "/sign-up"].includes(location.pathname);
    return onAuthPage ? null : (
      <nav aria-label="Account">
        <Link
          to={`/sign-in?next=${encodeURIComponent(location.pathname)}`}
          className={link}
        >
          Sign in
        </Link>
      </nav>
    );
  }

  return (
    <nav aria-label="Account" className="flex items-center gap-4">
      <span
        data-signed-in-as
        className="max-w-[10rem] truncate text-meta text-paper"
      >
        {session.user.name}
      </span>
      <button type="button" onClick={() => signOut()} className={link}>
        Sign out
      </button>
    </nav>
  );
}

/** A toggle for a signed-in action. Pressed means the viewer holds it. */
export function ActionButton({
  action,
  pressed,
  disabled,
  onClick,
  children,
}: {
  action: string;
  pressed: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-action={action}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-sm border px-3 py-1.5 font-display text-label uppercase transition-colors disabled:opacity-60 ${
        pressed
          ? "border-ink bg-ink text-paper"
          : "border-rule-strong bg-paper-raised text-ink hover:border-ink"
      }`}
    >
      {children}
    </button>
  );
}

/** A link back up the site. `back` names it for tests, as `data-back`. */
export function BackLink({
  to,
  back,
  children,
}: {
  to: string;
  back: string;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      data-back={back}
      className="inline-flex items-center gap-1 text-meta text-ink-muted hover:text-ink transition-colors"
    >
      <svg
        className="size-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path strokeLinecap="square" d="M15.75 19.5L8.25 12l7.5-7.5" />
      </svg>
      {children}
    </Link>
  );
}

/** A page for something that doesn't exist, with the way back up the site. */
export function NotFound({
  message,
  back,
}: {
  message: string;
  back: { to: string; label: string; id: string };
}) {
  return (
    <PageShell>
      <BackLink to={back.to} back={back.id}>
        {back.label}
      </BackLink>
      <p data-not-found className="mt-8 text-body text-ink-muted">
        {message}
      </p>
    </PageShell>
  );
}

/* ---------- people ---------- */

export function Avatar({
  src,
  name,
  className,
}: {
  src: string | null;
  name: string;
  className: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className={`${className} rounded-pill object-cover outline-1 -outline-offset-1 outline-ink/10`}
      />
    );
  }
  return (
    <span
      className={`${className} rounded-pill bg-rule flex items-center justify-center font-display text-label text-ink`}
    >
      {name[0]}
    </span>
  );
}

export function PunditChip({
  to,
  name,
  image,
}: {
  to?: string;
  name: string;
  image: string | null;
}) {
  const className =
    "flex w-fit items-center gap-2 rounded-sm border border-rule-strong bg-paper-raised px-2.5 py-1.5";
  const inner = (
    <>
      <Avatar src={image} name={name} className="size-5 shrink-0" />
      <span className="text-meta text-ink">{name}</span>
    </>
  );
  return to ? (
    <Link to={to} className={`${className} transition-colors hover:border-ink`}>
      {inner}
    </Link>
  ) : (
    <div className={className}>{inner}</div>
  );
}

/* ---------- verdicts ---------- */

const verdict = {
  correct: { label: "Correct", glyph: "✓", className: "bg-correct text-paper" },
  incorrect: {
    label: "Incorrect",
    glyph: "✕",
    className: "bg-incorrect text-paper",
  },
  void: {
    label: "Void",
    glyph: "–",
    className: "border border-rule-strong text-ink-muted",
  },
} as const;

/** A square verdict stamp. Colour is always paired with a glyph and a word. */
export function VerdictBadge({
  resolution,
}: {
  resolution: Resolution | null;
}) {
  if (!resolution)
    return (
      <span className="inline-flex items-center gap-1 text-meta text-ink-muted">
        <span aria-hidden="true">◷</span> Pending
      </span>
    );
  const v = verdict[resolution];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-display text-label uppercase whitespace-nowrap ${v.className}`}
    >
      <span aria-hidden="true">{v.glyph}</span>
      {v.label}
    </span>
  );
}

export function KindTag({ kind }: { kind: string }) {
  return (
    <span className="inline-flex items-center rounded-sm border border-rule-strong px-1.5 py-0.5 font-display text-label uppercase text-ink-muted">
      {kind}
    </span>
  );
}

/* ---------- numbers ---------- */

export function StatGrid({
  stats,
}: {
  stats: Array<{
    label: string;
    value: ReactNode;
    tone?: "correct";
    /** Names the number for tests, as `data-stat`. */
    id?: string;
    /** Names the number for the eval's page fields, as `data-field`. */
    field?: string;
  }>;
}) {
  return (
    <dl className="grid grid-cols-3 rounded-md border border-rule divide-x divide-rule bg-paper-raised">
      {stats.map((s) => (
        <div key={s.label} className="px-4 py-4 sm:px-6 sm:py-5">
          <dt className="font-display text-label uppercase text-ink-muted">
            {s.label}
          </dt>
          <dd
            data-stat={s.id}
            data-field={s.field}
            className={`mt-2 font-display text-stat tabular-nums ${s.tone === "correct" ? "text-correct" : "text-ink"}`}
          >
            {s.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Meter({
  pct,
  tone = "ink",
  children,
}: {
  pct: number;
  tone?: "ink" | "correct";
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-2 flex-1 rounded-pill bg-rule overflow-hidden">
        <div
          className={`h-full rounded-pill transition-all ${tone === "correct" ? "bg-correct" : "bg-ink"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-meta tabular-nums text-ink-muted">{children}</span>
    </div>
  );
}

/* ---------- paging ---------- */

/** The page number in the URL's `?page=`, or 1 when it's missing or invalid. */
export function usePageNumber() {
  const [params] = useSearchParams();
  const requested = Number(params.get("page") ?? "1");
  return Number.isInteger(requested) && requested >= 1 ? requested : 1;
}

/** Previous and next links for a list split into pages at `path?page=N`. */
export function Pager({
  path,
  page,
  pageCount,
}: {
  path: string;
  page: number;
  pageCount: number;
}) {
  const link = "hover:text-ink transition-colors";
  return (
    <nav
      aria-label="Pages"
      className="mt-6 flex items-center justify-between gap-4 text-meta text-ink-muted"
    >
      {page > 1 ? (
        <Link
          to={`${path}?page=${page - 1}`}
          rel="prev"
          data-page-link="prev"
          className={link}
        >
          ← Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="tabular-nums">
        Page {page} of {pageCount}
      </span>
      {page < pageCount ? (
        <Link
          to={`${path}?page=${page + 1}`}
          rel="next"
          data-page-link="next"
          className={link}
        >
          Next →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/* ---------- tables ---------- */

export type TakeRow = {
  id: string;
  slug: string;
  headline: string;
  kind: string;
  statedAt: string;
  resolutionOutcome: Resolution | null;
  pundit?: { slug: string; name: string; image: string | null };
};

export function TakesTable({ takes }: { takes: TakeRow[] }) {
  const th =
    "whitespace-nowrap py-2 pr-6 text-left font-display text-label uppercase text-ink-muted";
  return (
    <div className="-mx-4 -my-2 overflow-x-auto sm:-mx-6 lg:-mx-8">
      <div className="inline-block min-w-full px-4 py-2 align-middle sm:px-6 lg:px-8">
        <table className="w-full">
          <thead>
            <tr className="border-b-2 border-ink">
              <th scope="col" className={th}>
                Take
              </th>
              <th scope="col" className={th}>
                Kind
              </th>
              <th scope="col" className={th}>
                Date
              </th>
              <th scope="col" className={`${th} pr-0`}>
                Verdict
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {takes.map((take) => (
              <tr
                key={take.id}
                data-take={take.slug}
                data-stated-at={take.statedAt}
              >
                <td className="min-w-64 py-4 pr-6">
                  <div className="flex items-start gap-3">
                    {take.pundit && (
                      <Avatar
                        src={take.pundit.image}
                        name={take.pundit.name}
                        className="size-8 mt-0.5 shrink-0"
                      />
                    )}
                    <div>
                      <Link
                        to={`/takes/${take.slug}`}
                        className="inline-block max-w-xs whitespace-normal text-body font-semibold text-ink text-pretty underline decoration-transparent decoration-2 underline-offset-4 transition-colors hover:decoration-runway"
                      >
                        {take.headline}
                      </Link>
                      {take.pundit && (
                        <p className="mt-0.5 text-meta text-ink-muted">
                          <Link
                            to={`/pundits/${take.pundit.slug}`}
                            className="hover:text-ink transition-colors"
                          >
                            {take.pundit.name}
                          </Link>
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className="py-4 pr-6 align-top">
                  <KindTag kind={take.kind} />
                </td>
                <td className="py-4 pr-6 align-top whitespace-nowrap text-meta tabular-nums text-ink-muted">
                  {formatDate(take.statedAt)}
                </td>
                <td className="py-4 align-top">
                  <VerdictBadge resolution={take.resolutionOutcome} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
