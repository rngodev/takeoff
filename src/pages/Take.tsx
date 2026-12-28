import { useParams } from "react-router";
import { usePageData, useSignedInAction } from "../lib/actions";
import {
  ActionButton,
  BackLink,
  NotFound,
  KindTag,
  Meter,
  PageShell,
  PunditChip,
  StatGrid,
  TakesTable,
  VerdictBadge,
  formatDate,
  formatNumber,
  type Resolution,
} from "../components/ui";

const verdictDescription = {
  correct: "This take was verified as accurate.",
  incorrect: "This take did not hold up to scrutiny.",
  void: "This take was voided — the conditions needed to evaluate it never materialized.",
} as const;

type RelatedTake = {
  id: string;
  slug: string;
  headline: string;
  kind: "objective" | "subjective";
  statedAt: string;
  resolutionOutcome: Resolution | null;
};

type TakeData = {
  take: {
    id: string;
    slug: string;
    headline: string;
    kind: "objective" | "subjective";
    statedAt: string;
    source: string | null;
    pundit: {
      slug: string;
      name: string;
      image: string | null;
    };
    resolution: {
      outcome: Resolution;
      resolvedAt: string;
      notes: string | null;
    } | null;
    stats: {
      agree: number;
      disagree: number;
      boosts: number;
    };
  };
  /** The signed-in viewer's own position and boost; null when signed out. */
  viewer: {
    position: "agree" | "disagree" | null;
    boosted: boolean;
  } | null;
  moreTakes: RelatedTake[];
};

const allTakes = { to: "/takes", label: "All takes", id: "takes" };

export default function Take() {
  const { slug } = useParams<{ slug: string }>();
  const { data, loading, notFound, reload } = usePageData<TakeData>(
    slug ? `/api/takes/${slug}` : null,
  );
  const action = useSignedInAction(reload);
  const viewer = data?.viewer ?? null;

  const setPosition = (stance: "agree" | "disagree") =>
    viewer?.position === stance
      ? action.run("DELETE", `/api/takes/${slug}/position`)
      : action.run("PUT", `/api/takes/${slug}/position`, { stance });
  const setBoost = () =>
    action.run(viewer?.boosted ? "DELETE" : "PUT", `/api/takes/${slug}/boost`);

  if (!loading && notFound) {
    return <NotFound message="Take not found." back={allTakes} />;
  }

  const take = data?.take;
  const moreTakes = data?.moreTakes ?? [];
  const total = (take?.stats.agree ?? 0) + (take?.stats.disagree ?? 0);
  const agreePct =
    total > 0 ? Math.round(((take?.stats.agree ?? 0) / total) * 100) : 0;

  return (
    <PageShell>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <BackLink to={allTakes.to} back={allTakes.id}>
          {allTakes.label}
        </BackLink>
        {take && (
          <BackLink to={`/pundits/${take.pundit.slug}`} back="pundit">
            {take.pundit.name}
          </BackLink>
        )}
      </div>

      {loading ? (
        <div className="mt-8 text-meta text-ink-muted">Loading…</div>
      ) : take ? (
        <>
          <div className="mt-6">
            <div className="flex flex-wrap items-center gap-2">
              <KindTag kind={take.kind} />
              <span
                className="text-meta text-ink-muted"
                data-field="stated-at"
                data-value={take.statedAt}
              >
                {formatDate(take.statedAt)}
              </span>
              {take.source && (
                <>
                  <span className="text-ink-muted" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className="text-meta text-ink-muted"
                    data-field="source"
                  >
                    {take.source}
                  </span>
                </>
              )}
            </div>
            <h1
              className="mt-3 max-w-[30ch] font-display text-headline text-ink text-balance"
              data-field="headline"
            >
              {take.headline}
            </h1>

            <div className="mt-4" data-field="pundit">
              <PunditChip
                to={`/pundits/${take.pundit.slug}`}
                name={take.pundit.name}
                image={take.pundit.image}
              />
            </div>
          </div>

          {take.resolution && (
            <div className="mt-8 rounded-md border border-rule bg-paper-raised px-4 py-4 sm:px-6 sm:py-5">
              <div className="flex items-center gap-3">
                <span data-field="verdict" data-value={take.resolution.outcome}>
                  <VerdictBadge resolution={take.resolution.outcome} />
                </span>
                <span
                  className="text-meta text-ink-muted"
                  data-field="resolved-at"
                  data-value={take.resolution.resolvedAt}
                >
                  Resolved {formatDate(take.resolution.resolvedAt)}
                </span>
              </div>
              <p className="mt-3 text-body text-ink text-pretty">
                {verdictDescription[take.resolution.outcome]}
              </p>
              {take.resolution.notes && (
                <p
                  className="mt-2 text-body text-ink-muted text-pretty"
                  data-field="notes"
                >
                  {take.resolution.notes}
                </p>
              )}
            </div>
          )}

          <div className="mt-8">
            <StatGrid
              stats={[
                {
                  label: "Agreed",
                  value: formatNumber(take.stats.agree),
                  id: "agree",
                },
                {
                  label: "Disagreed",
                  value: formatNumber(take.stats.disagree),
                  id: "disagree",
                },
                {
                  label: "Boosted",
                  value: formatNumber(take.stats.boosts),
                  id: "boosts",
                },
              ]}
            />
          </div>

          {action.ready && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <ActionButton
                action="agree"
                pressed={viewer?.position === "agree"}
                disabled={action.pending}
                onClick={() => setPosition("agree")}
              >
                Agree
              </ActionButton>
              <ActionButton
                action="disagree"
                pressed={viewer?.position === "disagree"}
                disabled={action.pending}
                onClick={() => setPosition("disagree")}
              >
                Disagree
              </ActionButton>
              <ActionButton
                action="boost"
                pressed={viewer?.boosted ?? false}
                disabled={action.pending}
                onClick={setBoost}
              >
                {viewer?.boosted ? "Boosted" : "Boost"}
              </ActionButton>
              {action.error && (
                <span role="alert" className="text-meta text-incorrect">
                  {action.error}
                </span>
              )}
            </div>
          )}

          {total > 0 && (
            <div className="mt-3">
              <Meter pct={agreePct}>{agreePct}% agreed</Meter>
            </div>
          )}

          {moreTakes.length > 0 && (
            <div className="mt-10">
              <h2 className="font-display text-title text-ink">
                More from {take.pundit.name}
              </h2>
              <div className="mt-2">
                <TakesTable takes={moreTakes} />
              </div>
            </div>
          )}
        </>
      ) : null}
    </PageShell>
  );
}
