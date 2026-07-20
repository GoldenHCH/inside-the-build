# Example API service — Inside the Build

> Synthetic example: every repository name, prompt, event, and identifier below is invented.

## 1. Summary

- The candidate began by asking the agent to inspect the existing service before proposing changes.
- The initial implementation placed validation in the route handler, then moved it into middleware after the candidate challenged the duplication.
- The work used tests as the main feedback loop and added a regression case before changing the implementation.
- A failing integration test exposed a database-cleanup problem rather than an API-contract problem.
- The final pass focused on the error response and a clean test run rather than adding more scope.

## 2. Follow-up Questions

1. What made middleware a better boundary for validation than the original route-level approach?
2. How would you distinguish a product regression from test-environment contamination earlier?
3. What additional failure mode would you test if this endpoint accepted larger payloads?

## 3. Timeline

The candidate first asked the agent to inspect the project and identify the smallest change
that would add the endpoint [receipt 1]. After the agent proposed route-level validation,
the candidate redirected the design toward middleware to avoid duplicating validation
across handlers [receipt 2]. The agent ran the focused tests, found a failure caused by
leftover fixture data, and used the test database cleanup before rerunning the suite
[receipt 3].

This section illustrates the intended output shape, not a guarantee that the beta can
reconstruct a globally accurate order across several sessions.

## 4. Receipts

- **[1]** (claude-code, synthetic-01): "Inspect the existing service first and propose the smallest change for a POST /widgets endpoint."
- **[4]** (claude-code, synthetic-01): "Move the validation into middleware; both handlers will need the same rules."
- **[8]** (codex, synthetic-02): "The endpoint is passing now. The failure was stale fixture data, so keep the cleanup in the test harness."

---

*Inside the Build 0.1.0-beta.1. Synthetic example only; not generated from a real candidate session.*
