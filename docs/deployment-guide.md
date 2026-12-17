# Deployment guide – MCP server

Step by step, from a fresh machine to a public URL that Zoom Virtual Agent can reach. Allow about 15 minutes.

## 1. Prerequisites

- Node.js 18 or later (`node --version`)
- Git
- A way to expose a local port over HTTPS. This guide uses [ngrok](https://ngrok.com) (free account). Any reverse proxy or cloud host works.

## 2. Get the code

```bash
git clone https://github.com/nverley/zva-mcp-health-demo.git
cd zva-mcp-health-demo/server
npm install
```

## 3. Configure (optional)

```bash
cp .env.example .env
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | 3200 | HTTP port |
| `MCP_API_KEY` | empty | When set, `Authorization: Bearer <key>` or `x-api-key: <key>` is required on `/sse`, `/messages`, `/mcp`, `/audit` and `/demo/reset` |
| `SESSION_TTL_MIN` | 15 | Sliding lifetime of a member session, in minutes |
| `OTP_DEMO_CODE` | 123456 | Demo one-time passcode |
| `LOCK_MINUTES` | 5 | How long a member ID stays locked after 3 failed verifications |

The server reads environment variables only. To load the `.env` file with Node 20.6 or later: `node --env-file=.env server.mjs`. Otherwise export the variables in your shell, or keep the defaults.

## 4. Start and test

```bash
npm start
```

In a second terminal:

```bash
cd zva-mcp-health-demo/server
npm test
```

Expected result: `36 passed, 0 failed`. The suite resets the demo state at the start; restart the server afterwards to remove the cases it created.

Quick checks:

```bash
curl http://localhost:3200/            # server info and the 12 tools
curl http://localhost:3200/audit       # pseudonymized audit log
curl -X POST http://localhost:3200/demo/reset   # unlock member IDs and revoke sessions
```

## 5. Expose the server

```bash
ngrok http 3200
```

ngrok prints a public address such as `https://a1b2-c3d4.ngrok-free.app`. The URLs for Zoom Virtual Agent are:

| Transport | URL |
| --- | --- |
| Streamable HTTP (recommended) | `https://<your-ngrok-host>/mcp` |
| SSE | `https://<your-ngrok-host>/sse` |

Keep the ngrok terminal open during the demo. On the free plan the address changes at every restart: update the URL in Zoom Virtual Agent when it does.

## 6. Optional: protect the endpoint

Set `MCP_API_KEY` before starting the server, then add the same key as a header in the MCP connection settings of Zoom Virtual Agent (if your tenant supports custom headers). Without the key, the server answers `401`.

## 7. Before each demo

1. Restart the server (clean data).
2. Check the ngrok URL still matches the one configured in Zoom Virtual Agent.
3. Open `http://localhost:3200/audit` in a browser tab to show it at the end.
4. After isolation tests: `curl -X POST http://localhost:3200/demo/reset`.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `ACCOUNT_LOCKED` on a correct ID | 3 failed verifications on that ID | `POST /demo/reset` or wait 5 minutes |
| `SESSION_EXPIRED` mid-call | More than 15 minutes without a tool call, or server restarted | The agent re-verifies; increase `SESSION_TTL_MIN` if needed |
| Tools not visible in Zoom Virtual Agent | Wrong URL, ngrok stopped, or API key missing | Open `https://<host>/` in a browser; check the key |
| `401` responses | `MCP_API_KEY` set but not sent | Add the header in the MCP connection, or unset the variable |
| `npm test` fails on the first check | Server not running or another port | Start the server; set `PORT` for both commands |
