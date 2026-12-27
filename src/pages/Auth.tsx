import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { PageShell } from "../components/ui";
import { signIn, signUp, useSession } from "../lib/auth-client";

// Where to go once signed in: the page that sent the visitor here, if it's
// one of ours, or home.
function useNext() {
  const [params] = useSearchParams();
  const next = params.get("next");
  return next?.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function SignIn() {
  return <AuthForm mode="sign-in" />;
}

export function SignUp() {
  return <AuthForm mode="sign-up" />;
}

function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const next = useNext();
  const navigate = useNavigate();
  const { data: session, isPending } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isPending && session && !submitting) {
    return <Navigate to={next} replace />;
  }

  // The fields are read on submit rather than kept in state, so anything that
  // sets their values (autofill, a test driver) is what gets sent.
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const field = (name: string) =>
      (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "";

    setError(null);
    setSubmitting(true);
    const { error } =
      mode === "sign-in"
        ? await signIn.email({
            email: field("email"),
            password: field("password"),
          })
        : await signUp.email({
            name: field("name"),
            email: field("email"),
            password: field("password"),
          });
    setSubmitting(false);

    if (error) {
      setError(
        error.message ??
          (mode === "sign-in"
            ? "That email and password don't match."
            : "Couldn't create that account."),
      );
      return;
    }
    navigate(next, { replace: true });
  }

  const input =
    "mt-1 block w-full rounded-sm border border-rule-strong bg-paper-raised px-3 py-2 text-body text-ink focus:border-ink focus:outline-none";
  const label = "font-display text-label uppercase text-ink-muted";
  const query = next === "/" ? "" : `?next=${encodeURIComponent(next)}`;

  return (
    <PageShell>
      <h1 className="font-display text-headline text-ink">
        {mode === "sign-in" ? "Sign in" : "Sign up"}
      </h1>
      <form
        onSubmit={submit}
        data-auth-form={mode}
        className="mt-6 flex max-w-sm flex-col gap-4"
      >
        {mode === "sign-up" && (
          <label className={label}>
            Name
            <input name="name" required autoComplete="name" className={input} />
          </label>
        )}
        <label className={label}>
          Email
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            className={input}
          />
        </label>
        <label className={label}>
          Password
          <input
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete={
              mode === "sign-in" ? "current-password" : "new-password"
            }
            className={input}
          />
        </label>
        {error && (
          <p role="alert" className="text-meta text-incorrect">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="w-fit rounded-sm bg-ink px-4 py-2 font-display text-label uppercase text-paper transition-colors hover:bg-ink/90 disabled:opacity-60"
        >
          {mode === "sign-in" ? "Sign in" : "Sign up"}
        </button>
      </form>
      <p className="mt-6 text-meta text-ink-muted">
        {mode === "sign-in" ? (
          <>
            New here?{" "}
            <Link to={`/sign-up${query}`} className="text-ink underline">
              Sign up
            </Link>
          </>
        ) : (
          <>
            Have an account?{" "}
            <Link to={`/sign-in${query}`} className="text-ink underline">
              Sign in
            </Link>
          </>
        )}
      </p>
    </PageShell>
  );
}
