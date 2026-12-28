import { Link, useSearchParams } from "react-router";
import { usePageData } from "../lib/actions";
import { Avatar, PageShell, formatNumber } from "../components/ui";

type PunditsData = {
  pundits: Array<{
    slug: string;
    name: string;
    image: string | null;
    takes: number;
    correct: number;
    incorrect: number;
    /** Whether the signed-in viewer follows them; absent when signed out. */
    following?: boolean;
  }>;
  page: number;
  pageCount: number;
  total: number;
};

const PER_PAGE = 50;

export default function Pundits() {
  const [params] = useSearchParams();
  const requested = Number(params.get("page") ?? "1");
  const page = Number.isInteger(requested) && requested >= 1 ? requested : 1;
  const { data, loading } = usePageData<PunditsData>(
    `/api/pundits?page=${page}`,
  );

  // While the next page loads, the previous page's data is still here.
  const current = data?.page === page ? data : null;

  const th =
    "whitespace-nowrap py-2 pr-6 text-left font-display text-label uppercase text-ink-muted";

  return (
    <PageShell>
      <h1 className="font-display text-headline text-ink">Pundits</h1>
      <p className="mt-2 max-w-[52ch] text-body text-ink-muted text-pretty">
        Ranked by record: the share of their resolved takes that were correct.
      </p>

      {loading && !current ? (
        <div className="mt-8 text-meta text-ink-muted">Loading…</div>
      ) : current ? (
        <div data-pundits-page={current.page} className="mt-8">
          {current.pundits.length === 0 ? (
            <p className="text-body text-ink-muted">
              No pundits on this page.{" "}
              <Link to="/pundits" className="text-ink underline">
                Back to the top
              </Link>
            </p>
          ) : (
            <div className="-mx-4 -my-2 overflow-x-auto sm:-mx-6 lg:-mx-8">
              <div className="inline-block min-w-full px-4 py-2 align-middle sm:px-6 lg:px-8">
                <table className="w-full">
                  <thead>
                    <tr className="border-b-2 border-ink">
                      <th scope="col" className={`${th} w-0`}>
                        #
                      </th>
                      <th scope="col" className={th}>
                        Pundit
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        Takes
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        Record
                      </th>
                      <th scope="col" className={`${th} pr-0 text-right`}>
                        Accuracy
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {current.pundits.map((p, i) => {
                      const resolved = p.correct + p.incorrect;
                      return (
                        <tr
                          key={p.slug}
                          data-pundit={p.slug}
                          data-correct={p.correct}
                          data-incorrect={p.incorrect}
                          data-following={p.following ?? undefined}
                        >
                          <td className="py-4 pr-6 align-top text-meta tabular-nums text-ink-muted">
                            {(current.page - 1) * PER_PAGE + i + 1}
                          </td>
                          <td className="min-w-56 py-4 pr-6">
                            <div className="flex items-center gap-3">
                              <Avatar
                                src={p.image}
                                name={p.name}
                                className="size-8 shrink-0"
                              />
                              <Link
                                to={`/pundits/${p.slug}`}
                                className="text-body font-semibold text-ink underline decoration-transparent decoration-2 underline-offset-4 transition-colors hover:decoration-runway"
                              >
                                {p.name}
                              </Link>
                              {p.following && (
                                <span className="rounded-sm bg-ink px-1.5 py-0.5 font-display text-label uppercase text-paper">
                                  Following
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-4 pr-6 text-right text-meta tabular-nums text-ink-muted">
                            {formatNumber(p.takes)}
                          </td>
                          <td className="whitespace-nowrap py-4 pr-6 text-right text-meta tabular-nums">
                            <span className="text-correct">
                              <span aria-hidden="true">✓</span> {p.correct}
                            </span>{" "}
                            <span className="text-incorrect">
                              <span aria-hidden="true">✕</span> {p.incorrect}
                            </span>
                            <span className="sr-only">
                              {" "}
                              ({p.correct} correct, {p.incorrect} incorrect)
                            </span>
                          </td>
                          <td className="py-4 text-right font-display text-title tabular-nums text-ink">
                            {resolved > 0
                              ? `${Math.round((p.correct / resolved) * 100)}%`
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <nav
            aria-label="Pages"
            className="mt-6 flex items-center justify-between gap-4 text-meta text-ink-muted"
          >
            {current.page > 1 ? (
              <Link
                to={`/pundits?page=${current.page - 1}`}
                rel="prev"
                data-page-link="prev"
                className="hover:text-ink transition-colors"
              >
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="tabular-nums">
              Page {current.page} of {current.pageCount}
            </span>
            {current.page < current.pageCount ? (
              <Link
                to={`/pundits?page=${current.page + 1}`}
                rel="next"
                data-page-link="next"
                className="hover:text-ink transition-colors"
              >
                Next →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </div>
      ) : null}
    </PageShell>
  );
}
