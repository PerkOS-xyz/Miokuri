# Anti-slop rules for Miokuri's UI

This document lists what to avoid in Miokuri's UI so it doesn't look like a generic AI-generated screen, and what to do instead. The rules are paraphrased and consolidated from three sources:

- [Laith0003 ux-skill: Anti-AI-slop ban list](https://github.com/Laith0003/ux-skill/wiki/Anti-AI-slop-ban-list)
- [Kosta Canatselis: Spot the slop](https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c)
- [Refero skill: anti-ai-slop](https://github.com/referodesign/refero_skill)

We read them on 2026-12-07. Use this document in v0 prompts and when reviewing a design.

## Brand choices that override the generic rules

Some of the source rules forbid things our brand requires. We keep these on purpose:

- **Dark mode.** It is our default because Miokuri is a trading screen.
- **Solana colors.** They are the brand, not decoration. Each color has one job:
  - green #14F195: copied / you win / go
  - purple #9945FF: the agent and its decisions
  - blue #03E1FF: Polymarket, the outside price
  - magenta #DC1FFF: the Auditor and receipts
- **The purple→green gradient.** It is the brand gradient. It may appear only on the seal and on one hero number, nowhere else.

## The rules we follow

### Typography
- Don't use Inter. We use Shippori Mincho for display, Instrument Sans for body text, and IBM Plex Mono for numbers.
- Use sentence case everywhere.
- Use caps with wide tracking only for short labels.
- Show hierarchy through weight and size, not through color.

### Color
- One job per color, and a color that has no job is not used.
- Text must meet a contrast ratio of at least 4.5:1.

### Layout
- Avoid three equal cards in a row and grids where every block has the same weight.
- Use progressive disclosure. A beginner sees one decision and one action at a time; the professional terminal is optional.
- Don't fill space with decoration. Every visual element must carry data.

### Components
- Use one primary button per view.
- Every state is designed: empty, loading (with a skeleton), error in plain language, hover, focus, disabled.
- Don't use emoji as icons.
- Use a card only when it contains an interaction.

### Copy
- Don't use filler verbs such as "empower", "unlock" or "leverage".
- Use concrete numbers ("you put in 5, you get back 9.63 if NO"), not round or invented figures.
- Lead with what matters and cut until cutting more would hurt.

### Data viz
- Charts use our palette.
- Color in a chart only carries meaning.
- The numbers use the same type and spacing as the rest of the UI.

### Motion
- Animate only to signal a change of state.
- Routine animations last 100–150 ms and use a curved easing.
- Nothing pulses forever unless something is live.

## Review tests

- **Three seconds.** Before reading any copy, does the screen look like AI made it? Look for the default font, a purple gradient and three cards.
- **Identity.** Hide the logo. Is it still clearly Miokuri? The 見 seal, the agent's voice and the receipts should give it away.
- **Copy.** If deleting 30% of the text makes the screen better, keep deleting.
- **Cards.** Remove the border, shadow and background from a card. If understanding doesn't suffer, it wasn't a card.
- **Progressive disclosure.** At each step, ask whether the beginner needs to see this control right now.
- **Stranger.** Give the screen to someone who doesn't trade. Can they say what will happen if they press the main button?
