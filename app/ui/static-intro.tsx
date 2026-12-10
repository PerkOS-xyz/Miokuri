import { NET } from "@/lib/network";
import { seatTitle } from "@/lib/crew";
import { Faq } from "./faq";

/**
 * What the page says before the live desk has loaded, and what search engines and AI assistants read in the HTML:
 * the same hero as the landing, the two markets and what is live in each, how a decision is made, and the FAQ.
 * No hooks and no live numbers, so it renders on the server.
 */
const SEATS: [string, string][] = [
  [seatTitle("scout"), "turns outside signals into structured ones: a Polymarket price, a tracked wallet's fills, a post from X"],
  [seatTitle("strategist"), "decides which sources to follow and how much edge to require"],
  [seatTitle("risk"), "five fixed gates, no model: fresh, worth it after costs, size, room left, allowed"],
  [seatTitle("trader"), "the only seat that can spend, and only inside the mandate Risk issued"],
  [seatTitle("auditor"), "writes a receipt for every decision and anchors its SHA-256 root on Solana"],
];

export function StaticIntro({ err }: { err?: string }) {
  return (
    <main className="mx-auto max-w-[1100px] px-5 pb-20 pt-10">
      <header className="flex items-center gap-3">
        <div className="seal grid h-10 w-10 place-items-center font-display text-2xl" aria-hidden>見</div>
        <p className="font-display text-[20px]">Miokuri</p>
        <p className="ml-auto flex items-center gap-2 text-[12.5px] text-dim">
          <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-go" aria-hidden />{err ? `Could not load the live desk: ${err}` : "Loading the live desk…"}
        </p>
      </header>

      <section className="mt-14 max-w-3xl">
        <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">AI copy trading for prediction markets &amp; perps</p>
        <h1 className="mt-3 font-display text-[34px] leading-[1.15] sm:text-[46px]">The copy trader that knows when to say <em className="text-sol not-italic">no</em>.</h1>
        <p className="mt-5 text-[16px] leading-relaxed text-mute">
          Miokuri is an AI copy-trading desk on Solana. Two AI models (a Strategist and an Auditor) and plain code (the Scout reads prices; the Risk seat and the Trader, the only seat that spends, run on fixed rules) watch Polymarket and buy
          only when what&apos;s left after fees and price impact clears the bar; the BTC, ETH and SOL perps give it a second opinion on price questions. Copy a buy yourself while it still beats its costs at the price you&apos;d pay (by the same bar Miokuri asked of itself), or turn on Autopilot and it
          copies for you from a wallet you own, inside limits you set. Every yes and every no is written on Solana, so you can check the record yourself.
        </p>
        <ul className="mt-5 flex flex-wrap gap-2 text-[12.5px]">
          <li className="inline-flex items-center gap-2 rounded-full border border-go/40 bg-go/10 px-3 py-1.5"><span className="h-1.5 w-1.5 rounded-full bg-go" aria-hidden />Prediction markets <span className="text-go">· live on pm-AMM</span></li>
          <li className="inline-flex items-center gap-2 rounded-full border border-hold/40 bg-hold/10 px-3 py-1.5"><span className="h-1.5 w-1.5 rounded-full bg-hold" aria-hidden />Perps <span className="text-hold">· second opinion on price questions</span></li>
        </ul>
        <p className="mt-4 text-[12.5px] text-dim">{NET.fine}</p>
      </section>

      <section className="mt-14" aria-label="Two markets">
        <h2 className="font-display text-[clamp(1.5rem,3vw,2rem)] leading-tight">Prediction markets and perps</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-go/30 p-5">
            <h3 className="font-display text-[20px]">Prediction markets</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-mute">Polymarket questions mirrored on pm-AMM on Solana. The crew buys when the price gap survives fees, price impact, slippage and delay; you can copy a buy by hand or with Autopilot while it still beats its costs at the price you&apos;d pay (by the same bar Miokuri asked of itself).</p>
          </div>
          <div className="rounded-2xl border border-hold/30 p-5">
            <h3 className="font-display text-[20px]">Perps</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-mute">The BTC, ETH and SOL perps on Pacifica price the same question a second way, and Risk uses the lower of the two fair prices. Miokuri doesn&apos;t trade perps; its old paper &quot;would copy&quot; rule was retired after its public grading.</p>
          </div>
        </div>
      </section>

      <section className="mt-14" aria-label="How a decision is made">
        <h2 className="font-display text-[clamp(1.5rem,3vw,2rem)] leading-tight">How a decision is made</h2>
        <ol className="mt-4 space-y-2 text-[14px] leading-relaxed">
          {SEATS.map(([who, what], i) => <li key={who}><span className="text-paper">{i + 1}. {who}</span> <span className="text-mute">{what}.</span></li>)}
        </ol>
      </section>

      <Faq />
    </main>
  );
}
