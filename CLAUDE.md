# Working on Windward

- Use subagents when it makes sense: larger or independent pieces of work go to a background subagent in its own git worktree and branch (`work/<topic>`). The main session stays free as the orchestrator: it answers right away, hands out work, reviews, merges and publishes.
- Several agents share one computer: run heavy jobs (tests, builds, browser runs) one at a time.
- Every push to `main` runs the tests and publishes the game publicly. Run typecheck, tests, build and `npm run test:e2e` first.
