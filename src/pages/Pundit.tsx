import { useParams } from "react-router";
import { usePageData, useSignedInAction } from "../lib/actions";
import {
  ActionButton,
  Avatar,
  BackLink,
  NotFound,
  Meter,
  PageShell,
  StatGrid,
  TakesTable,
  formatNumber,
  type Resolution,
} from "../components/ui";

type PunditData = {
  pundit: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    image: string | null;
    url: string | null;
    stats: {
      takes: number;
      correct: number;
      incorrect: number;
      pending: number;
      followers: number;
    };
  };
  /** Whether the signed-in viewer follows this pundit; null when signed out. */
  viewer: { following: boolean } | null;
  takes: Array<{
    id: string;
    slug: string;
    headline: string;
    kind: "objective" | "subjective";
    statedAt: string;
    resolutionOutcome: Resolution | null;
  }>;
};

const allPundits = { to: "/pundits", label: "All pundits", id: "pundits" };

export default function Pundit() {
  const { slug } = useParams<{ slug: string }>();
  const { data, loading, notFound, reload } = usePageData<PunditData>(
    slug ? `/api/pundits/${slug}` : null,
  );
  const action = useSignedInAction(reload);
  const following = data?.viewer?.following ?? false;

  if (!loading && notFound) {
    return <NotFound message="Pundit not found." back={allPundits} />;
  }

  const pundit = data?.pundit;
  const takes = data?.takes ?? [];
  const { correct = 0, incorrect = 0 } = pundit?.stats ?? {};
  const resolved = correct + incorrect;
  const accuracyPct =
    resolved > 0 ? Math.round((correct / resolved) * 100) : null;

  return (
    <PageShell>
      <BackLink to={allPundits.to} back={allPundits.id}>
        {allPundits.label}
      </BackLink>

      {loading ? (
        <div className="mt-8 text-meta text-ink-muted">Loading…</div>
      ) : pundit ? (
        <>
          <div className="mt-6 flex items-start gap-5">
            <Avatar
              src={pundit.image}
              name={pundit.name}
              className="size-16 shrink-0 sm:size-20"
            />
            <div>
              <h1
                className="font-display text-headline text-ink text-balance"
                data-field="name"
              >
                {pundit.name}
              </h1>
              {pundit.description && (
                <p
                  className="mt-2 max-w-[52ch] text-body text-ink-muted text-pretty"
                  data-field="description"
                >
                  {pundit.description}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                {action.ready && (
                  <ActionButton
                    action="follow"
                    pressed={following}
                    disabled={action.pending}
                    onClick={() =>
                      action.run(
                        following ? "DELETE" : "PUT",
                        `/api/pundits/${slug}/follow`,
                      )
                    }
                  >
                    {following ? "Following" : "Follow"}
                  </ActionButton>
                )}
                <span className="text-meta tabular-nums text-ink-muted">
                  <span data-stat="followers">
                    {formatNumber(pundit.stats.followers)}
                  </span>{" "}
                  {pundit.stats.followers === 1 ? "follower" : "followers"}
                </span>
                {action.error && (
                  <span role="alert" className="text-meta text-incorrect">
                    {action.error}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-8">
            <StatGrid
              stats={[
                {
                  label: "Takes tracked",
                  value: pundit.stats.takes,
                  field: "takes",
                },
                {
                  label: "Verified correct",
                  value: pundit.stats.correct,
                  tone: "correct",
                  field: "correct",
                },
                {
                  label: "Accuracy",
                  value: accuracyPct !== null ? `${accuracyPct}%` : "—",
                },
              ]}
            />
          </div>

          {accuracyPct !== null && (
            <div
              className="mt-3"
              data-field="resolved"
              data-value={`${correct}/${resolved}`}
            >
              <Meter pct={accuracyPct} tone="correct">
                {correct} of {resolved} resolved takes
              </Meter>
            </div>
          )}

          <div className="mt-10">
            <h2 className="font-display text-title text-ink">Takes</h2>
            <div className="mt-2">
              <TakesTable takes={takes} />
            </div>
          </div>
        </>
      ) : null}
    </PageShell>
  );
}
