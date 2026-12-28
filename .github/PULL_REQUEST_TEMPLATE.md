<!-- Fill in what applies and delete the rest. The full lists live in docs/CONTRIBUTING.md. -->

## What changed

<!-- One paragraph: the behavior or document that changed, and why. -->

## Verification

- [ ] Focused tests for the changed behavior are green (docs-only changes:
      exempt)
- [ ] `pnpm typecheck`, `pnpm lint` and `pnpm format:check` are clean
- [ ] User-facing changes were verified in a real browser at 1280px and 390px,
      not just jsdom
- [ ] New routes/mounts follow ADR-0008 (integration-owned wiring; gates scoped
      to their own prefix)
- [ ] Facts stated in docs (routes, admin tiers, rate-limit buckets, env
      variables) still pass `tests/unit/docsTruth.test.ts`
- [ ] Cross-cutting conventions discovered along the way are recorded in
      AGENTS.md

<!-- Remember: commit subjects follow Conventional Commits — releases are derived from them. -->
