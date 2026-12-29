import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  formatNumber,
  PageShell,
  PunditChip,
  StatGrid,
  TakesTable,
  type Resolution,
} from "../components/ui";

type HomeData = {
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
  pundits: Array<{
    id: string;
    slug: string;
    name: string;
    image: string | null;
  }>;
  stats: { total: number; correct: number; pending: number };
};

export default function Home() {
  const [data, setData] = useState<HomeData | null>(null);

  useEffect(() => {
    fetch("/api/home")
      .then((r) => r.json() as Promise<HomeData>)
      .then(setData);
  }, []);

  // The numbers count every take, not just the latest ones listed below.
  const stats = [
    {
      label: "Takes tracked",
      value: data?.stats.total,
      field: "takes",
    },
    {
      label: "Verified correct",
      value: data?.stats.correct,
      tone: "correct" as const,
      field: "correct",
    },
    {
      label: "Pending verdict",
      value: data?.stats.pending,
      field: "pending",
    },
  ].map((s) => ({
    ...s,
    value: s.value === undefined ? "—" : formatNumber(s.value),
  }));

  return (
    <PageShell>
      <h1 className="font-display text-headline text-ink text-balance sm:text-display">
        Take{" "}
        <span className="bg-[linear-gradient(var(--color-runway),var(--color-runway))] bg-size-[100%_40%] bg-bottom bg-no-repeat box-decoration-clone px-1">
          accountability
        </span>
        .
      </h1>
      <p className="mt-3 max-w-[56ch] text-body text-ink-muted text-pretty">
        Welcome to the home of competive punditry.
      </p>

      {data && data.pundits.length > 0 && (
        <div className="mt-8 flex flex-wrap gap-2">
          {data.pundits.map((pundit) => (
            <span key={pundit.id} data-pundit-chip={pundit.slug}>
              <PunditChip
                to={`/pundits/${pundit.slug}`}
                name={pundit.name.split(" ")[0]}
                image={pundit.image}
              />
            </span>
          ))}
        </div>
      )}

      <div className="mt-6">
        <StatGrid stats={stats} />
      </div>

      {data && (
        <div data-home-takes className="mt-8">
          <h2 className="font-display text-label uppercase text-ink-muted">
            Latest takes
          </h2>
          <div className="mt-3">
            <TakesTable
              takes={data.takes.map((t) => ({
                ...t,
                pundit: {
                  slug: t.punditSlug,
                  name: t.punditName,
                  image: t.punditImage,
                },
              }))}
            />
          </div>
          <Link
            to="/takes"
            data-all-takes
            className="mt-4 inline-flex text-meta text-ink-muted underline underline-offset-4 hover:text-ink transition-colors"
          >
            All takes
          </Link>
        </div>
      )}
    </PageShell>
  );
}
