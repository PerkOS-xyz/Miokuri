# Miokuri — copy trading for Solana prediction markets & perps

Built by PerkOS · [www.miokuri.xyz](https://www.miokuri.xyz) · [@PerkOS_Miokuri](https://x.com/PerkOS_Miokuri)

**An AI desk that buys prediction-market trades on Solana only when what's left after fees and price impact clears its bar (the perps give a second opinion on price questions),
and writes a receipt for every yes and every no.**

Copy trading usually fails the same way: by the time you copy, the price has moved and fees take the rest, and the
leaderboard only shows the winners. Miokuri's five seats (two AI models, plus fixed-rule code for reading prices, for risk and
for the Trader, the only seat that spends) check every signal against its full cost before anything is bought, say no to a large share of them, and anchor a SHA-256 receipt of each decision on Solana, refusals included, so
the record can't be edited or cherry-picked.

![The Miokuri crew](public/brand/miokuri-crew-1200.webp)

## What's live

| | Prediction markets | Perps |
|---|---|---|
| Markets | Polymarket questions mirrored on **pm-AMM** on Solana | BTC, ETH, SOL on **Pacifica** |
| What it's for | the desk trades; you copy | a **second opinion** on price questions: the chance the perp implies (price and 30-day volatility) next to the crowd's; Risk prices a trade against the lower of the two |
| Trades | **Live**: the desk buys on-chain; you copy a buy by hand or with Autopilot while it still beats its costs at the price you'd pay (by the same bar Miokuri asked of itself) | **None.** An earlier paper "would copy" rule was graded 24 h after each call, lost about 100 bps per call after costs, and was retired (grades stay public) |
| Receipts | every decision, anchored on Solana | the perp's chance is saved in the receipt of each price-market decision |
| Network today | devnet (test money); mainnet-ready behind one switch | public price APIs |

**Live on Solana mainnet, read-only: the position check** ([miokuri.xyz/positions](https://www.miokuri.xyz/positions)). The desk
checks the full cost before you copy; this checks what you already hold, in both markets. Paste a wallet and see its open
perps (Jupiter Perps, Jupiter's Beta markets, Phoenix, Pacifica) and predictions (Jupiter Prediction) together: how far each is
from liquidation, what closing costs now, and whether the market changed its rules since. Every hour it reads the terms of
those markets (leverage, margin, fees, status, closing dates, and the text that decides a prediction's payout) and records each change.

| API | What it answers | Price |
|---|---|---|
| `GET /api/positions?wallet=<address>` | a wallet's open perps and predictions, with what deserves a look in each | 20 calls a day free, then $0.05 in USDC per call with [x402](https://www.x402.org) (v2, Solana mainnet). No account, no key |
| `GET /api/rules?since=<date>&venue=<venue>&market=<market>` | what changed in the rules of the markets | the same |

**Alerts on Telegram.** After checking a wallet, a person can ask to be told when the price nears a liquidation, a market changes
its rules, a result is disputed, a market is about to close or a payout is waiting. Perps are read every 15 minutes and
predictions every hour; each thing is told once. One wallet per chat; `/stop` deletes both. The channel is one adapter
(`lib/alerts`). It is off until `TELEGRAM_BOT_TOKEN` is set; the first pass after that connects the bot by itself. `scripts/telegram-token.sh` loads the token (from the clipboard, never printed) and publishes.

**Aun** answers about all of this in the chat on every page, typed or by voice, for a wallet that signed in. It only reads.

Each market is one adapter behind `PositionSource` (`lib/positions`) and `RuleSource` (`lib/rules`); a market that doesn't answer is
named as unread, never shown as empty.

Also live: a **decision graph** of every receipt, a **strategy library** with forward-only records (pretend money,
no backtests), a **creator marketplace**, and **Autopilot**, which copies from a Swig smart wallet you own, inside
limits you sign; its daily cap is enforced on-chain and one signature revokes it.

## Why Solana

- **Receipts cost a fraction of a cent**, so the desk can anchor every decision, including the thousands of noes.
- **Swig smart-wallet roles** give Autopilot a narrow, revocable permission: one program (pm-AMM), a daily cap the
  chain enforces, and separate fee roles that can only pay Miokuri's fee account and the liquidity fund. The user is
  the root and can revoke or withdraw at any time.
- **pm-AMM** makes a prediction market an on-chain AMM anyone can price against, and the copy fee settles in the
  same transaction as the trade. On devnet, half of the 1% copy fee goes back into the market's pool as liquidity (the desk
  deposits it with `deposit_liquidity`, logged with its tx). On mainnet Miokuri has no pools of its own: the whole fee goes to its treasury. The fee
  and the split are configurable (`NEXT_PUBLIC_MIOKURI_FEE_BPS`, `NEXT_PUBLIC_MIOKURI_FEE_POOL_SHARE`).
- Perps are a second opinion, not a product: Miokuri doesn't trade them (see the retired paper rule above).

## Verify it yourself

1. Open any decision on the site and press **Verify in your browser**: it fetches the receipt's canonical JSON,
   hashes it with SHA-256 in your browser and compares it with the root.
2. Follow **On Solana** to the Memo transaction that carries that root.
3. Or download it (`/api/receipt/<id>?raw=1`) and run `shasum -a 256` yourself.

## How a turn works

| Role | Job | Model | Can spend |
|---|---|---|---|
| Scout | Turns outside sources into structured signals: a Polymarket price, a followed wallet's fills, a call pasted from X | regular | no |
| Strategist | Decides which sources to follow, the net edge required and the Kelly fraction | regular | no |
| Risk | Five deterministic gates: freshness, edge net of copy cost, fractional Kelly, exposure caps, mandate | none | no |
| Trader | Executes the strategy inside the mandate Risk issued; its answer is clamped before signing | regular, picked so it doesn't refuse an order that's inside its mandate | **yes, only role** |
| Auditor | Checks the fill against the mandate, writes the receipt, anchors its SHA-256 root on-chain (Memo) | regular | no |

`net edge = |p_source − p_pmAMM| − fee − price impact − slippage buffer − latency penalty − inference cost`

Mirror markets are Polymarket questions re-opened on pm-AMM at the price Polymarket showed about
24 hours earlier, so the gap the agent trades is real drift, not a staged number.

## Architecture

The core never imports a vendor SDK, a vendor URL or a vendor name. Everything outside the desk
plugs in behind a port (`lib/ports.ts`) and is chosen in one place (`lib/wiring.ts`).

| Port | What it is | Adapter today | Swap by |
|---|---|---|---|
| `Venue` | where the desk trades: balances, markets, quotes, buys, market creation | `lib/venues/pmamm.ts` (pm-AMM, Solana devnet) | `VENUE` |
| `MarketSource` | outside prices, price history, holders, wallet fills | `lib/sources/polymarket.ts` | `SOURCE` |
| `LlmProvider` | one JSON completion per role | `lib/llm/openai-compatible.ts` (OpenRouter by default) | `LLM`, `LLM_BASE_URL` |
| `StateStore` | the desk's state document and its writer lease | `lib/stores/{file,redis,postgres,tiered,firestore}.ts` | `STORE` |
| `Anchor` | where receipt roots are written | `lib/anchors/solana-memo.ts` | `ANCHOR` |
| `Judge` | typed judgments with probabilities (side, on topic, promotional) for calls pasted from X | `lib/judges/typesafe.ts` (TypeSafe Jev) | `JUDGE` |

Core (ports and types only): `lib/agents/*` (the five roles; Risk is a pure function over a
`MarketView`), `lib/desk.ts` (the turn), `lib/receipt.ts` (canonical JSON and hashing),
`lib/store.ts` (state, hydration, locking), `lib/history.ts` (chart series), `lib/http.ts`.

To add a provider: implement the port in a new file, add one line to the table in
`lib/wiring.ts`, set the variable. Names shown in logs, receipts and `/api/state` come from the
adapter (`name`, `unit`, `network`), not from the core.

Hosting is not assumed either: on a host with throwaway instances (detected, or `DESK_EPHEMERAL=1`)
the desk needs a shared store; without one it serves its recorded history read-only.

Money and state rules the core keeps, whatever the adapters are:

- **Ledger.** Every confirmed buy is written to `ledger` in the state and pushed to the store at once, before the
  Auditor and the anchor run. Market, source, daily-spend and daily-loss caps are computed from the ledger, not
  from the receipt list (a display window of the last 150). The ledger keeps at least 30 days, up to 5,000 entries.
- **Price limit on-chain.** The venue is given a minimum output of `max(slippage floor, amount / mandate max price)`,
  so a fill cannot cost more per share than the mandate allows. If the fresh quote is already over, nothing is sent.
- **One writer.** On a shared store the whole state is written only under the writer lease, after a read of the
  store that succeeded; if that read fails the turn does nothing. A failed write is not retried outside the lease.
  Each lease has a random owner token and is released only by its owner. It lasts 90 s and is not renewed: routes
  run at most 60 s (`maxDuration`), and a writer past its lease stops signing and writing.
- **Owner actions fail closed.** Without `ADMIN_TOKEN` they are open only under `next dev` on your machine; a
  production build or a serverless host refuses them.
- **Visitor trades are verified.** `/api/visit` records a trade only after the venue confirms the transaction,
  its signer and its market on-chain.

## Visitors: connect a wallet, copy a decision

A visitor connects a Solana wallet through **Dynamic** (Phantom, Solflare, Backpack, or an email wallet) or uses a
throwaway wallet kept in the browser. Both are adapters behind one browser-side port (`lib/wallets/types.ts`), so the
panel does not know which one it is using. Every signature is checked against the devnet genesis hash first.

**Copy this decision** is a button on every copied receipt. It buys the same market and side with the visitor's own
wallet, and never at a worse price per share than the agent allowed itself: if the price has moved past that limit,
nothing is sent. The server records the trade only after it checks on-chain that the transaction is confirmed, signed
by that wallet and touched that market, and the receipt shows how many visitors copied it.

Test funds come from the pm-AMM faucet. When the faucet hits its shared daily cap, the desk sends 25 test mUSDC once
per wallet (`/api/stake`, capped per day and in total, keeping a reserve for the agent), and covers fee SOL the same way.

**My desk** (the second tab, where a first connection lands) is the visitor's own dashboard: positions read from the
chain for that wallet, the decisions it copied (with the agent's price and limit), favorite sources, and its own
strategy (stake per copy, minimum net edge, favorites only). "Fits your strategy" lists the agent's recent decisions
that clear those rails, marks the ones whose price already moved past the agent's limit, and copies the rest with one
signature. Favorites and strategy are saved only with a signed message from the wallet (`/api/me`, checked
server-side, ten minutes to use); the message says it cannot move funds. There is no auto-copy: the visitor signs
every trade.

Set `NEXT_PUBLIC_DYNAMIC_ENV_ID` to turn wallet connect on (enable SVM with Solana Devnet in that Dynamic environment).
Without it, visitors get the browser wallet.

## Autolearning (on by default)

After every turn the desk marks its own receipts at the source's current price, per source:

- For copies, the result per share is the current price minus the average price paid.
- For signals it let go at the edge gate, the result per share is what the copy would have returned after costs.

When a source has a clear enough record (at least three decisions, each at least ten minutes old, all pointing the same way), the Strategist moves one setting by one bounded step. The possible moves are:

- **Tighten:** raise the net edge required, or lower the size weight.
- **Relax:** lower the net edge required.
- **Demote:** switch the source from execute to paper.
- **Promote:** switch the source from paper to execute.

Each move is a **Lesson**. It is hashed like a receipt, anchored on-chain as `perkos-agent:v1:LESSON:<root>` and can be checked at `/api/receipt/<id>`. A lesson counts only decisions made since the previous lesson on that source, so no decision is evidence twice. Learning never asks for more than 0.3 pts less edge than the Strategist set. Every value stays inside the rails, and Risk clamps it again. A source that has been set to ignore is never followed again. To freeze learning, set `LEARNING=off`.

Still venue-specific on purpose: the visitor's burner wallet in the browser (`lib/burner/*`,
`lib/solana/pm-amm-helpers.ts`) signs pm-AMM transactions directly, and `scripts/spike.cjs` and
`scripts/add-liquidity.cjs` are pm-AMM tooling.

## Run

```bash
npm install
cp .env.example .env.local   # add OPENROUTER_API_KEY (optional: the fleet falls back to rules)
node scripts/spike.cjs       # creates .keys/agent-devnet.json and claims test mUSDC
npm run dev
```

The agent wallet also needs a little devnet SOL for fees.

Checks: `npm run lint`, `npm run typecheck` and `npm test` run on every push (`.github/workflows/tests.yml`).
`npm run smoke` reads a running deployment without changing it, and checks one receipt against Solana on its own.
`/api/health` answers 503 when the storage, the agents' turns or the anchor wallet is down, for an uptime monitor.

### Programs that read the pages

Nobody is blocked for good, and nobody reads without end. `proxy.ts` asks the door (`lib/door.ts`) before the desk, a decision, a creator or a copy check is rendered: a program reads 100 pages a day (UTC), a person 300 per browser and then one click for another 300 (a rule of the Vercel firewall checks that a person's browser pressed it: `vercel firewall rules add "Continue button: people only" --condition '{"type":"path","op":"eq","value":"/api/pass"}' --action challenge --yes && vercel firewall publish`), a search engine 2,000 per address. After that the answer is `429` with the time to come back. Checking a decision (`/api/receipt/<id>`) and the pages that explain the desk are never counted. If the count can't be kept, the page is served. The counting (`lib/access/`) is the same code [Tadashi](https://github.com/PerkOS-xyz/Tadashi) uses, where a program past its free pages is told a price and can pay it.

## Honest limits

- Runs on devnet today: test tokens, no value. Mainnet is one setting away and stays off until it is funded and reviewed. Not financial advice, no promise of returns.
- Nothing is traded on a perp venue. The perp-implied chance is a textbook random-walk estimate, not a prediction.
- Mirror markets are resolved manually by the agent wallet (pm-AMM has no oracle), following the Polymarket rule.
- Source PnL is unrealised, marked at the current Polymarket price.
- Calls pasted from X are evidence level 1: paper only until they earn a record.

## Security

See [SECURITY.md](SECURITY.md) to report a vulnerability privately.

## License

[MIT](LICENSE)
