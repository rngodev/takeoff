interface CloudflareBindings {
  DATABASE_URL: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  SENTRY_DSN: string;
  USE_LOCAL_DB?: string;
  ASSETS: Fetcher;
}
