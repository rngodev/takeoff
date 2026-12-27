import { createAuthClient } from "better-auth/react";

// The API is served from the same origin as the app, so without VITE_APP_URL
// (as in a local build) the client talks to whichever origin served the page.
export const authClient = createAuthClient({
  baseURL: import.meta.env.VITE_APP_URL ?? window.location.origin,
});

export const { signIn, signUp, signOut, useSession } = authClient;
