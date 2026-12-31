# Demo SaaS — a support inbox that never leaks to the AI provider

A 60-line Node server with no dependencies, showing the two things a customer of yours
actually sees:

1. **Their ticket is masked before it reaches the model.** The email comes back in the reply;
   the card number and the API key stay masked, permanently.
2. **A small badge in the corner** — *Protected by Precloak* — linking to a public page that
   verifies the site is really routing through the gateway.

![The demo, side by side](../../docs/screenshots/saas-demo-protected.png)

## Run it

```bash
# terminal 1 — the gateway
cd precloak
PRECLOAK_MOCK_MODE=true npx tsx server.ts          # or point UPSTREAM_* at a real provider

# terminal 2 — create an account, a key and a badge site (or do it in the dashboard UI)
curl -s -c jar -X POST localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"you@acme.test","name":"Acme","password":"correct-horse-battery"}'

curl -s -b jar -X POST localhost:3000/api/account/keys \
  -H 'content-type: application/json' -d '{"name":"demo","environment":"live"}'

curl -s -b jar -X POST localhost:3000/api/account/sites \
  -H 'content-type: application/json' -d '{"domain":"localhost:4321","label":"Acme Support"}'

# terminal 3 — the demo, with the key and site id from above
PRECLOAK_URL=http://localhost:3000 \
PRECLOAK_KEY=pc_live_... \
PRECLOAK_SITE=site_... \
node examples/saas-demo/server.mjs
```

Open <http://localhost:4321>, press **Draft reply**, and read the two panes: what the provider
received, and what your customer sees.

## What to copy into your own product

| Piece | Where |
|---|---|
| One call to `/api/v1/chat/completions` instead of your provider, with `precloak.restore_categories` | `server.mjs` → `POST /api/reply` |
| Keeping the key server-side (the browser never sees it) | `server.mjs` substitutes only the gateway URL and the public site id into the HTML |
| The badge | `index.html`, one `<script>` tag |
| Credit guard (`402`) and the credits header | `server.mjs` handles `402` and shows `credits_remaining` |

The badge is a closed-shadow-DOM web component: your site's CSS cannot break it, your site's
scripts cannot rewrite what it says, it follows the visitor's light/dark preference, and it makes
no network requests of its own.
