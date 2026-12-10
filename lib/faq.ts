/**
 * The questions people actually search for, answered in plain words. Used three ways, always the same text: on the
 * landing page, in the server-rendered HTML that crawlers and AI assistants read, and as FAQPage structured data.
 * Keep every answer true for both networks (devnet today, mainnet behind one switch).
 */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is Miokuri?",
    a: "Miokuri is an AI copy-trading desk for prediction markets and perps on Solana. A crew of five reads signals (Polymarket prices, top wallets, posts from X) and checks each one against its full cost: AI models plan and audit (Kenji · Strategist, Tadashi · Auditor); Hikari · Scout reads price feeds with plain code (and X posts with a small model); Aun · Risk and Rin · Trader run on fixed rules, so the only seat that spends money never follows a model. It buys only when what's left after fees and price impact clears its bar; the perps give a second opinion on price questions. Every decision, including every no, gets a receipt anchored on Solana.",
  },
  {
    q: "Who is in Miokuri's crew?",
    a: "Miokuri is the lead character and the desk itself. Its Solana crew has five seats: Hikari · Scout reads the signals; Kenji · Strategist decides what to follow and how much edge to require; Aun · Risk is five fixed gates, a stone komainu that never uses a model; Rin · Trader is the only seat that can spend, and only inside the limit Risk sets; Tadashi · Auditor writes the receipt for every decision and anchors it on Solana.",
  },
  {
    q: "How is it different from copying top traders or a Polymarket copy trading bot?",
    a: "By the time you copy a trader, the price has moved and fees take the rest. Miokuri prices that first: the gap against fees, price impact, slippage and delay. It says no to a large share of them, and the noes are on the public record too, so the results can't be cherry-picked.",
  },
  {
    q: "Does Miokuri trade perps?",
    a: "Prediction markets are live: the desk trades on pm-AMM on Solana and you can copy one of its buys while it still beats its costs at the price you'd pay (by the same bar Miokuri asked of itself). Miokuri doesn't trade perps. The BTC, ETH and SOL perps on Pacifica price the same question a second way (“Two markets, one question”), and Risk uses the lower of the two fair prices. An earlier paper rule (“would copy” a perp when a day's move looked like it would continue) was graded 24 h after each call, lost about 100 bps per call after costs, and was retired; its grades stay public.",
  },
  {
    q: "Does Miokuri hold my money?",
    a: "No. You trade from your own wallet and sign every trade. Autopilot copies from a Swig smart wallet you own, through a limited role: it can only use pm-AMM, Solana enforces its daily cap, and one signature revokes it. Your own wallet is never touched.",
  },
  {
    q: "How do I check a decision?",
    a: "Open any decision and press Verify in your browser: it hashes the receipt with SHA-256 and compares it with the root written on Solana. You can also open the Solana transaction or download the receipt and run shasum yourself.",
  },
  {
    q: "What does it cost?",
    a: "Miokuri charges nothing on your own trades (the market's own 2% pool fee still applies), and practicing a strategy with pretend money is free. Copying a Miokuri decision costs 1% of the trade, paid in the same transaction: half goes to Miokuri and half is set aside for that market's pool, deposited as liquidity once it adds up to 0.10 test USDC on devnet (1 USDC on mainnet). Not financial advice; no promise of returns.",
  },
];
