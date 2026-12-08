# Security

Miokuri moves real tokens on Solana. If you find a way to move someone's funds, see someone else's private data,
or get the desk to sign something it shouldn't, please tell us privately first.

## Reporting

- Send a direct message to [@PerkOS_Miokuri](https://x.com/PerkOS_Miokuri) on X asking for a private channel, or open a
  [private security advisory](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
  on this repository.
- Include what you did, what happened, and on which network (devnet or mainnet). Never test with other people's
  funds or wallets: use devnet, your own wallets and test money.
- Please don't open a public issue for a vulnerability before it is fixed.

## What's in scope

- The web app and its API routes (`app/api/*`), the agent's signing paths (`lib/solana`, `lib/venues`),
  the autopilot's delegated wallets (`lib/agent-wallets`) and the checks the browser runs before a signature
  (`lib/agent-wallets/check.ts`).
- The on-chain programs Miokuri calls (pm-AMM, Swig) belong to their own projects: report issues in them there.

## How the project protects itself

- No private key, token or database URL is ever committed. Mainnet keys live outside the repository
  (`lib/keys.ts`); `gitleaks` with Solana key rules runs before every push (`.githooks/pre-push`,
  enable with `git config core.hooksPath .githooks`).
- A wallet's private data is shown only to a browser signed in as that wallet (`lib/session.ts`).
- Test scripts refuse to run anywhere but devnet.
- Every decision is written as a receipt whose SHA-256 root is anchored on Solana, so the record can't be edited
  after the fact.

## Known dependency advisories

`npm audit` (December 2026) reports 14 high and 25 moderate advisories, none critical, all inside third-party SDKs:
`@solana/spl-token` and `bigint-buffer`, `@anchor-lang/core` (`toml`), `@pm-amm/sdk`, the Dynamic and WalletConnect
wallet stack (`ws`, `viem`, `abitype`, `zod`, `query-string`, `decode-uri-component`). None has a fixed version
upstream yet (`fixAvailable: false`), and forcing downgrades would break those SDKs, so they are tracked rather than
patched. They are re-checked before each release.

This is a hackathon-stage project: it has had internal reviews, not a professional audit.
