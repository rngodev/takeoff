import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useSession } from "./auth-client";

/**
 * Loads a page's API data, and loads it again whenever the viewer signs in or
 * out, or `reload` is called (after an action changes it). A 404 sets
 * `notFound`.
 */
export function usePageData<T>(path: string | null) {
  const { data: session } = useSession();
  const userId = session?.user.id ?? null;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return;
    let current = true;
    fetch(path)
      .then((r) => {
        if (r.status === 404) {
          if (current) setNotFound(true);
          return null;
        }
        return r.json() as Promise<T>;
      })
      .then((d) => {
        if (current && d) setData(d);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [path, userId, version]);

  return {
    data,
    loading,
    notFound,
    reload: () => setVersion((v) => v + 1),
  };
}

/**
 * Sends a signed-in action to the API. A signed-out viewer is sent to sign in
 * instead, and comes back to this page afterwards; nothing is sent.
 */
export function useSignedInAction(onDone: () => void) {
  const { data: session, isPending: sessionPending } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toSignIn = () =>
    navigate(`/sign-in?next=${encodeURIComponent(location.pathname)}`);

  async function run(method: "PUT" | "DELETE", path: string, body?: unknown) {
    if (!session) {
      toSignIn();
      return;
    }
    setPending(true);
    setError(null);
    try {
      const response = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (response.status === 401) {
        toSignIn();
        return;
      }
      if (!response.ok) {
        setError("That didn't go through. Try again.");
        return;
      }
      onDone();
    } finally {
      setPending(false);
    }
  }

  // Until the session has loaded, an action can't tell a signed-in viewer
  // from a signed-out one, so controls wait for `ready` before showing.
  return { run, pending, error, ready: !sessionPending };
}
