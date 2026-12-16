import { BRAND } from "../config";
import { feeConfig } from "../fees";
import type { T } from "../i18n";
import { NET } from "../network";

/**
 * The words of the long pages: How it works, Contact and Terms. Built per request from the settings the desk really
 * runs with (network, fee), so a page can't promise what the code doesn't do. Drawn by app/ui/doc-page.tsx.
 */
export const CONTACT_EMAIL = "contact@perkos.xyz";
export const REPO = "https://github.com/PerkOS-xyz/Miokuri";
/** Shown on the Terms page. Change it with the text. */
export const TERMS_UPDATED = "2026-12-15";

export interface DocLink { href: string; label: string }
export interface DocSection { id: string; title: string; body?: string[]; items?: { term: string; body: string }[]; list?: string[]; note?: string; links?: DocLink[] }
export interface Doc { title: string; description: string; kicker: string; heading: string; lead: string; updated?: string; cta?: DocLink; sections: DocSection[] }

export const DOC_SLUGS = ["how", "contact", "terms"] as const;
export type DocSlug = (typeof DOC_SLUGS)[number];

export function docOf(slug: DocSlug, t: T): Doc {
  return slug === "how" ? how(t) : slug === "contact" ? contact(t) : terms(t);
}

const feeLine = (t: T) => {
  const { bps } = feeConfig();
  return bps > 0
    ? t("Copying a Miokuri decision costs {fee}% of the trade. It is already counted in the price you see before you sign.", { fee: bps / 100 })
    : t("Copying a Miokuri decision has no Miokuri fee right now.");
};

const how = (t: T): Doc => ({
  title: t("How it works"),
  description: t("How Miokuri decides whether a prediction-market trade is worth copying: the price gap, the costs, the five checks, and the receipt written on Solana."),
  kicker: t("How it works"),
  heading: t("From a signal to a yes or a no, step by step"),
  lead: t("Miokuri watches prediction markets, works out what copying a trade really costs, and buys only when something is left after those costs. This page explains it without jargon."),
  cta: { href: "/x", label: t("Try it: X-ray a trade") },
  sections: [
    {
      id: "market", title: t("What a prediction market is"),
      body: [
        t("It is a market where people trade on whether something will happen. Each side, YES or NO, has a price between 1¢ and 99¢. If your side happens, each share pays $1. If it doesn't, it pays nothing."),
        t("The price works like a chance. If YES costs 34¢, the market gives it about a 34% chance."),
      ],
    },
    {
      id: "late", title: t("Why copying is harder than it looks"),
      body: [t("You see someone make a good trade and want the same one. By the time you buy, two things have changed.")],
      items: [
        { term: t("The price moved"), body: t("Others saw it too. You pay more than they did, so there is less left to gain.") },
        { term: t("Costs take a bite"), body: t("There is the market's fee, and your own purchase pushes the price up a little. On a small difference, that can be all of it.") },
      ],
      note: t("Miokuri's name comes from this: miokuri (見送り) is Japanese for watching something go by and letting it go."),
    },
    {
      id: "crew", title: t("The five seats of the desk"),
      items: [
        { term: `Hikari · ${t("Scout")}`, body: t("Reads the outside signals: Polymarket prices, wallets it follows, posts from X.") },
        { term: `Kenji · ${t("Strategist")}`, body: t("Decides which sources to follow and how much must be left after costs. It uses an AI model.") },
        { term: `Aun · ${t("Risk||the crew seat that can say no")}`, body: t("Runs five fixed checks. If one fails, the trade stops there. No AI model decides here.") },
        { term: `Rin · ${t("Trader")}`, body: t("The only seat that can spend, and only up to the amount and price Risk allowed. It follows a fixed rule.") },
        { term: `Tadashi · ${t("Auditor")}`, body: t("Writes a receipt for every decision, yes or no, and puts its fingerprint on Solana. It uses an AI model for its notes.") },
      ],
    },
    {
      id: "checks", title: t("The five checks"),
      items: [
        { term: t("Is it fresh?"), body: t("The signal is recent and the market is still open.") },
        { term: t("Is it worth it?"), body: t("What is left after every cost is above the desk's bar.") },
        { term: t("How much?"), body: t("There is a sensible amount to put in, based on how much is left.") },
        { term: t("Is there room?"), body: t("The desk is still inside its limits for that market, that source and that day.") },
        { term: t("Is it allowed?"), body: t("The source has earned the right to move money. New ones only get practice copies.") },
      ],
    },
    {
      id: "perps", title: t("The second opinion"),
      body: [t("Some questions are about a price, like whether BTC will reach a level. For those, Miokuri also reads the perps market (contracts that follow the price of BTC, ETH or SOL) and works out the chance it implies. Risk uses the lower of the two. Miokuri doesn't trade perps.")],
    },
    {
      id: "receipt", title: t("The receipt, and how to check it"),
      body: [
        t("Every decision has a receipt with the numbers it used. Its fingerprint, a short code computed from the text, is written on Solana. If anyone changed the receipt later, even us, the fingerprint would no longer match."),
        t("Open any decision and press Verify. Your own browser computes the fingerprint again and reads the one on Solana directly from a public Solana node."),
        t("A receipt proves what was decided and when. It doesn't prove the decision was right: for that there is the public record, with the good ones and the bad ones."),
      ],
    },
    {
      id: "you", title: t("What you can do"),
      items: [
        { term: "Copy X-ray", body: t("Paste a Polymarket link and see what copying it costs right now. Free, no wallet.") },
        { term: t("Practice"), body: t("Follow a strategy with pretend money and see how it does from today on.") },
        { term: t("Copy by hand"), body: t("Copy one of Miokuri's buys while it still beats its costs at your price. You sign it in your wallet.") },
        { term: "Autopilot", body: t("It copies for you from a separate smart wallet that you own, inside the limits you sign. Solana enforces the daily cap, and one signature turns it off.") },
        { term: "Aun", body: t("Ask in your language about a decision, a market or your desk. Aun reads and explains. It never trades.") },
      ],
    },
    {
      id: "cost", title: t("What it costs"),
      body: [
        t("Copy X-ray, practice, the record and the receipts are free. So are the trades you choose yourself, apart from the market's own fee."),
        feeLine(t),
      ],
    },
    {
      id: "limits", title: t("What Miokuri doesn't do"),
      list: [
        t("It doesn't hold your money or your keys."),
        t("It doesn't give financial advice or tell you what will happen."),
        t("It doesn't promise returns. You can lose all of what you put in a trade."),
        ...(NET.testMoney ? [t("It doesn't use real money today: everything runs on Solana's test network, with test money that has no value.")] : []),
      ],
      links: [{ href: "/terms", label: t("Read the terms") }, { href: "/contact", label: t("Contact us") }],
    },
  ],
});

const contact = (t: T): Doc => ({
  title: t("Contact"),
  description: t("How to reach the people behind Miokuri: email, X and GitHub."),
  kicker: t("Contact"),
  heading: t("Write to us"),
  lead: t("Miokuri is built by PerkOS. Write in the language you prefer."),
  sections: [
    {
      id: "email", title: t("Email"),
      body: [t("For questions, problems, partnerships or press. If it's about a decision, include its receipt number (it starts with “r”).")],
      links: [{ href: `mailto:${CONTACT_EMAIL}`, label: CONTACT_EMAIL }],
    },
    { id: "x", title: "X", body: [t("News and short questions.")], links: [{ href: `https://x.com/${BRAND.x}`, label: `@${BRAND.x}` }] },
    {
      id: "bugs", title: t("Bugs and code"),
      body: [t("The code is public. Open an issue for a bug or an idea. For a security problem, write to the email above instead, so it can be fixed before it is public.")],
      links: [{ href: `${REPO}/issues`, label: t("Open an issue on GitHub") }],
    },
    {
      id: "safe", title: t("Nobody from Miokuri will ask for your keys"),
      body: [t("We never ask for your recovery phrase, your password or a transfer, by email, on X or anywhere else. If someone does, it isn't us.")],
    },
  ],
});

const terms = (t: T): Doc => ({
  title: t("Terms"),
  description: t("The terms for using Miokuri: what it is, who can use it, the fee, the risks and what data it keeps."),
  kicker: t("Terms"),
  heading: t("Terms of use"),
  lead: t("Written to be read. By using Miokuri you accept them; if you don't agree, please don't use it."),
  updated: TERMS_UPDATED,
  sections: [
    {
      id: "what", title: t("What Miokuri is"),
      body: [
        t("Miokuri is software made by PerkOS. It reads public prices, calculates what copying a trade costs, records its own decisions and lets you make or copy trades from your own wallet."),
        NET.testMoney
          ? t("Today it runs on Solana's test network (devnet). The money in it is test money: it has no value and can't be exchanged for anything. The test network can be reset, and what you have there can disappear.")
          : t("It runs on Solana mainnet. Trades use real USDC from your own wallet, and they can't be undone."),
        t("Miokuri is not a broker, an exchange or a bank, and it isn't the other side of your trades."),
      ],
    },
    {
      id: "advice", title: t("No advice, no promises"),
      body: [
        t("Nothing here is financial, legal or tax advice, including the decisions of the desk, Copy X-ray, strategies published by other people and the answers of Aun. They are calculations and records, not recommendations."),
        t("Past results say nothing certain about future ones. You can lose everything you put in a trade. You decide, and the result is yours."),
      ],
    },
    {
      id: "who", title: t("Who can use it"),
      body: [
        t("You must be 18 or older, or of legal age where you live, and using Miokuri must be legal there. You are responsible for knowing your local rules."),
        t("Trading with real money is not available to people in the United States, the United Kingdom, the European Union, Brazil, Argentina, South Korea or Australia, nor in places under international sanctions. This list can change."),
        t("Don't use a VPN, a proxy or any other means to hide where you are and get around these limits."),
      ],
    },
    {
      id: "wallet", title: t("Your wallet and Autopilot"),
      body: [
        t("You keep your keys. Nothing moves without your signature or outside the limits you signed. Keep your recovery phrase safe: we don't have it and can't recover it."),
        t("Autopilot works from a separate smart wallet that you own. You set its limits, and you can turn it off or withdraw at any time. While it is on, it copies without asking you each time, and those trades are yours."),
        ...(NET.testMoney ? [t("The quick test wallet is kept only in your browser. If you clear your browser's data, it is gone. Never send real money to it.")] : []),
      ],
    },
    {
      id: "fee", title: t("The fee"),
      body: [feeLine(t), t("Markets and the Solana network charge their own fees, which are not ours. People who publish a strategy may charge for following it; the price is shown before you pay.")],
    },
    {
      id: "others", title: t("Services we don't control"),
      body: [t("Miokuri depends on others: Solana, Polymarket's public prices, pm-AMM, Pacifica, Swig, wallet apps and AI models. They can fail, be late or be wrong, and each has its own terms. A price can change between the moment you see it and the moment your trade lands.")],
    },
    {
      id: "data", title: t("What data we keep"),
      list: [
        t("Your wallet address, the trades you make or copy here, and the settings you save. Trades on Solana are public forever; we can't delete them."),
        t("Three cookies of our own: one that keeps you signed in for a week, one that remembers your language, and, if many pages were opened from your connection and you press Continue, one with a random number that remembers it for a day. Vercel, which hosts the app, may check in your browser that a person pressed it, and remembers that for an hour. No advertising cookies."),
        t("Anonymous counts of how pages and buttons are used, without your wallet or your address."),
        t("Your internet address, turned into a code and for a short time only, to stop abuse."),
        t("What you ask Aun goes to an AI model provider to write the answer, with public data and the summary of your desk. We don't store the conversation. Don't write private information there."),
        t("Copy X-ray results are saved for 90 days under a link that anyone who has it can open. They don't say who made them."),
      ],
      note: t("To have the settings saved for your wallet deleted, write to us from the Contact page."),
      links: [{ href: "/contact", label: t("Contact") }],
    },
    {
      id: "rules", title: t("What isn't allowed"),
      list: [
        t("Attacking the service, overloading it or trying to get into other people's desks."),
        t("Manipulating markets, or using Miokuri with money from a crime."),
        t("Pretending to be Miokuri, PerkOS or another person."),
      ],
    },
    {
      id: "liability", title: t("As is"),
      body: [t("Miokuri is offered as it is, without guarantees that it will always work, be exact or be available. As far as the law allows, PerkOS is not responsible for losses that come from using it, from your decisions or from the failure of a service we don't control.")],
    },
    {
      id: "changes", title: t("Changes"),
      body: [t("We may change these terms. The date at the top says when they last changed. If you keep using Miokuri after that, the new ones apply. If a translation says something different, the English version is the one that counts.")],
    },
  ],
});
