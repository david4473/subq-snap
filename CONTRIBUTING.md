# Contributing to subq-snap

Thanks for helping out! Bug reports, docs fixes, and pull requests are all welcome.

## Ground rules

- This is an **unofficial** SDK. It follows the public docs at [docs.subq.ai](https://docs.subq.ai). When the API and the SDK disagree, the API wins, so please link the relevant docs page in your issue or PR.
- Never paste API keys, customer data, or other private request content into issues, PRs, or test fixtures.
- Be kind. See the [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting started

Requirements: **Node 22.18+ or 24.11+** and npm for development (the build and test tools need it; `.nvmrc` pins Node 24). The published SDK itself still runs on Node 18+.

```bash
git clone https://github.com/david4473/subq-snap.git
cd subq-snap
npm install
```

| Command | What it does |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` over source, tests and examples |
| `npm test` | Vitest, including type-level tests (`expectTypeOf`) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run build` | ESM + CJS + type declarations into `dist/` |
| `npm run smoke` | Load the built package and run a mocked request (works on Node 18+) |
| `npx tsx examples/<file>.ts` | Run an example against the real API (needs `SUBQ_API_KEY`) |

The tests mock `fetch`, so they don't need an API key and never call the real API.

## Project layout

```
src/
  client.ts      SubQSnap client, Decisions and Models resources, HTTP + retries
  types.ts       Request, response, question and answer types
  questions.ts   q.noul / q.choice / q.score builders
  answers.ts     Helpers for reading answers
  images.ts      Image encoding helpers (runtime-agnostic)
  node.ts        Node-only helpers, exported as "subq-snap/node"
  validation.ts  Client-side request validation
  errors.ts      Error classes
  constants.ts   Base URL, models, documented limits
  pricing.ts     Cost estimate
tests/           Vitest suites
examples/        Runnable examples
```

## Making a change

1. **Open an issue first** for anything bigger than a small fix, so we can agree on the approach.
2. Create a branch from `main`.
3. Make your change. Please:
   - Keep the SDK **dependency-free at runtime** and working in any runtime with `fetch`. Node-only code goes in `src/node.ts`.
   - Keep answer types inferred from questions. If you touch `types.ts` or `questions.ts`, add an `expectTypeOf` test.
   - Add or update tests for behaviour changes.
   - Update `README.md` for anything user-facing.
   - Add a line under **Unreleased** in [`CHANGELOG.md`](CHANGELOG.md).
4. Run `npm run typecheck && npm test && npm run build` locally.
5. Open a pull request and fill in the template.

### When the API changes

If SubQ changes a limit, model ID, or response field:

- Update `src/constants.ts` (limits, models, deprecations) and `src/types.ts`.
- Update the matching validation rule in `src/validation.ts`.
- Link the docs page or release note in your PR.

## Commit messages

Short and descriptive, in the imperative: `Add retry for 409 responses`, `Fix image size check for padded base64`. [Conventional Commits](https://www.conventionalcommits.org/) prefixes (`fix:`, `feat:`, `docs:`) are welcome but not required.

## Releasing (maintainers)

1. Move the **Unreleased** entries in `CHANGELOG.md` under a new version heading.
2. Bump the version in `package.json` **and** `SDK_VERSION` in `src/constants.ts`.
3. Commit and push, then tag: `git tag -a v0.2.0 -m "subq-snap 0.2.0" && git push origin v0.2.0`.
4. Create a GitHub release from the tag. The **Publish** workflow checks that the tag matches `package.json` and that the version isn't on npm yet, runs the type check, tests and build, then publishes.

Publishing uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers), so there's no npm token to manage, and provenance is attached automatically. The one-time setup is on the package's npm **Settings** page: add a **Trusted Publisher** for GitHub Actions with repository `david4473/subq-snap` and workflow `publish.yml`.

npm never accepts the same version twice, so a release for a version that's already on npm fails at the check step.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
