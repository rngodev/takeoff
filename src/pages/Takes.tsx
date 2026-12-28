import { usePageData } from "../lib/actions";
import {
  PageShell,
  Pager,
  TakesTable,
  usePageNumber,
  type Resolution,
} from "../components/ui";

type TakesData = {
  takes: Array<{
    id: string;
    slug: string;
    headline: string;
    kind: "objective" | "subjective";
    statedAt: string;
    punditSlug: string;
    punditName: string;
    punditImage: string | null;
    resolutionOutcome: Resolution | null;
  }>;
  page: number;
  pageCount: number;
  total: number;
};

export default function Takes() {
  const page = usePageNumber();
  const { data, loading } = usePageData<TakesData>(`/api/takes?page=${page}`);

  // While the next page loads, the previous page's data is still here.
  const current = data?.page === page ? data : null;

  return (
    <PageShell>
      <h1 className="font-display text-headline text-ink">Takes</h1>
      <p className="mt-2 max-w-[52ch] text-body text-ink-muted text-pretty">
        Every take we track, newest first.
      </p>

      {loading && !current ? (
        <div className="mt-8 text-meta text-ink-muted">Loading…</div>
      ) : current ? (
        <div data-takes-page={current.page} className="mt-8">
          {current.takes.length === 0 ? (
            <p className="text-body text-ink-muted">No takes on this page.</p>
          ) : (
            <TakesTable
              takes={current.takes.map((t) => ({
                ...t,
                pundit: {
                  slug: t.punditSlug,
                  name: t.punditName,
                  image: t.punditImage,
                },
              }))}
            />
          )}
          <Pager
            path="/takes"
            page={current.page}
            pageCount={current.pageCount}
          />
        </div>
      ) : null}
    </PageShell>
  );
}
