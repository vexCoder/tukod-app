# Tukod

## Models

- Every change to the code is made by the latest Opus model.
- A session running on another model starts a child session on the latest Opus model at high effort to make the change, and does not edit code itself.

## Structure

Packages live in `libs` and `apps`, and are named `@tukod/<folder>`. A lib's name starts with its kind:

- `infra-*`: outside systems, like agents over ACP, the database or git
- `tool-*`: shared tools
- `core-*`: the logic, like boards and their flow, review checks or test runs

## Database

- Until tukod's first stable release there is only one migration. To change the schema, edit `libs/infra-db/src/adapters/sqlite/schema.ts`, delete `libs/infra-db/migrations/sqlite/`, run `pnpm db:generate` in `libs/infra-db`, and delete the local database file.
- After the first stable release, every schema change is a new migration, and existing migrations are never edited.

## Branches

- `main` is production. `dev` is development.
- Every change is made on a branch cut from `dev`.
- When `dev` has moved, rebase the branch onto `dev`. Do not merge `dev` into the branch.
- A finished branch is rebased onto `dev` and then merged into `dev`. Because it was rebased first, the merge is a fast-forward: every commit is kept, there is no merge commit, and `dev` stays a straight line.
- Never rebase `dev` or `main`.
- Merged branches are kept, not deleted. The next branch number is one more than the highest number on any branch.
- `dev` is merged into `main` to release. There are no release branches.

### Branch names

Format: `<type>/<number>-<name>`, for example `feat/0001-google-auth`.

- **type**: `feat`, `fix`, `chore`, `docs`, `refactor` or `test`.
- **number**: four digits, counting up by one across all branches, starting at `0001`. After `9999` it continues with five digits (`10000`).
- **name**: what the change is, in lower-case words joined by hyphens. Use verbs and nouns only, with no articles: `google-auth` or `add-gauth`, not `add-the-google-auth`.

## Commit messages

Format: `<type>: <summary>`.

- One line, with no body or trailers.
- The summary says what the change does, in the present tense.

Examples:

- `feat: show each work item's own diff`
- `fix: stop test runs from outliving the board`
- `chore: ignore env files inside src`

## Tests

A test is worth having only if it fails when the behaviour breaks.

- **Unit**: one function or class, with no file system, network, git or agent. Everything it calls is mocked, so only its own logic runs. Each mock behaves the way the real one's contract says, so the test still fails when the logic breaks. It sits next to the file it tests.
- **Integration**: real pieces wired together. Agents are replaced by saved answers. It sits in the package's `tests` folder.
- **End-to-end**: the whole desktop app, launched and clicked through the way a user would. Only the main journeys get one. It sits in `apps/desktop/tests/e2e`, named `*.e2e.ts` so Vitest doesn't run it.

Tools:

- Unit and integration tests run on Vitest through `vp test`, imported from `vite-plus/test`.
- React components are tested in Vitest's browser mode, in real Chromium, with `vitest-browser-react` and Vitest's own `page` locators. Not with Testing Library or a fake DOM.
- End-to-end tests run on Playwright Test, which launches the Electron app.

Rules:

- When a test fails, fix the cause. If the only way to pass is a workaround, stop and ask the human. A workaround is anything that passes without fixing the cause: weakening or skipping a test, hardcoding a value, faking the broken part, or hiding an error.
- Take expected values from the spec, not from what the code returns.
- Assert exact results through the public interface of what is tested: the package for integration tests, the function or class for unit tests. A unit test also checks what it asked its mocks to do.
- Watch a new test fail before it counts.
- Every feature has at least one integration test.
- Every function or class with logic of its own, like a service, gets unit tests next to its file, in addition to the feature's integration test.
- Never say tests pass unless you ran them.
- Unit and integration tests pass before a branch merges into `dev`.
