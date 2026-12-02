# Make Anything

Type a project (or paste a Reddit post) and get its parts list, with an Amazon search link for each item. Weapon- and violence-related projects are refused.

## How it works

`server.js` serves `public/index.html` and exposes `POST /api/parts`, which sends the text to Claude and returns a JSON parts list. The Anthropic API key stays on the server as an environment variable and never reaches the browser. No dependencies; needs Node 20+.

## Deploy on Railway

1. Push this folder to a GitHub repo.
2. In Railway: New Project → Deploy from GitHub repo → pick it.
3. In the service's **Variables**, add `ANTHROPIC_API_KEY`.
4. In **Settings → Networking**, click **Generate Domain**.

Optional variables: `MODEL` (default `claude-haiku-5-5`), `PER_IP_PER_HOUR` (default 15), `DAILY_CAP` (default 500 lookups/day).

Also set a monthly spend limit for the key in the Anthropic Console.

## Run locally

```sh
ANTHROPIC_API_KEY=sk-ant-... npm start
# open http://localhost:3000
```

Never commit your key. `.env` files are git-ignored.
