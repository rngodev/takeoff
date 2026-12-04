## Browser coverage

The `browser` effects drive Takeoff's UI in Lightpanda, through
`scripts/browse.mjs`. Each effect is one action: a list of steps that opens a
page, clicks a link, and checks where it landed and what it shows. An action
fails on a failed step, a page error, a console error, a failed request or an
unexpected HTTP error status.

### Covered

| Page | Actions |
| --- | --- |
| Home (`/`) | Visit, and check it lists every seeded take; click a pundit chip, a take link and a pundit link in the table |
| Take (`/takes/:slug`) | Visit a sample of distinct takes (at least 25); click the back link, the pundit chip and a "more takes" link |
| Pundit (`/pundits/:slug`) | Visit a sample of distinct pundits (at least 15); click the "All takes" back link and a take link |
| Missing take or pundit | Visit, see the not-found message, leave through the header logo |
| Header (every page) | Click the logo, both nav links and both mobile menu links |

The signals check that every action succeeded at least once
(`browser-every-action-ran`), that no action failed (`browser-no-errors`), that
the home page lists every seeded take (`browser-home-lists-every-take`) and that
the take and pundit samples are big enough (`browser-sampled-takes`,
`browser-sampled-pundits`).

### Not reachable

- **Signing up, signing in, and anything a signed-in user does.** Takeoff has no
  sign-up or sign-in UI yet, and no UI that writes data. Sign-up is covered
  through the API by the `api.auth.sign-up` effect.
- **Every take and pundit page.** CI seeds a few thousand takes and about 50
  pundits, more than a 3-minute run should open one by one. Each visit opens one
  not yet visited, so the run opens a sample of distinct pages, and the home page
  check confirms every take is listed.
- **Unknown paths** (such as `/nope`). Takeoff has no catch-all route, so they
  render an empty page with nothing to check.
- **Layout.** Lightpanda doesn't lay pages out, so the eval checks content and
  navigation, not what's visible at a given screen size. The mobile menu is
  clicked through the DOM whatever the viewport.
