# CLAUDE.md

## Rules

- Public repo: never add a `Claude-Session:` trailer or any claude.ai link to commits, PR titles or PR bodies. This rule beats the default attribution guidance.
- Safeguards: a decision that limits something for security, stability, performance, memory, parity or compatibility is a safeguard (decision D50). Each one is listed in `docs/safeguards.md` and marked with a `Safeguard S<n>` comment in the code. Never loosen or remove one on the way to something else, not even to make a test pass or to fit a budget. Changing one is a decision of its own that cites its id.
- Decisions: the decisions of design are in `docs/decisions.md` (`D<n>`, never reused). Changing one is a new decision that names the old id.
