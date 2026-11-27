# Tukod

## Models

- Every change to the code is made by the latest Opus model.
- A session running on another model starts a child session on the latest Opus model at high effort to make the change, and does not edit code itself.

## Structure

Packages live in `libs` and `apps`, and are named `@tukod/<folder>`.

| Layer | Folder         | Holds                                                      |
| ----- | -------------- | ---------------------------------------------------------- |
| 1     | `libs/infra-*` | Outside systems: agents over ACP, the database, git        |
| 2     | `libs/tool-*`  | Shared tools                                               |
| 3     | `libs/core-*`  | The logic: boards and their flow, review checks, test runs |
| 4     | `libs/engine`  | Ties the libs together into the API the apps call          |
| 5     | `apps/*`       | `web`, the UI, and `desktop`, the Electron shell           |

- A package imports only from layers below it.
- Libs are plain TypeScript with no framework. Frameworks appear only in `apps`.
- Each lib has one public entry file, `src/index.ts`. Nothing imports a lib's inner files.
- A lib is handed what it needs when it is created and never builds it. `tool-` and `core-` libs import only types from `infra-` libs. The real classes are created in `apps`.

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

- **Unit**: pure logic, with no file system, network, git or agent. If it needs more than one stand-in, it is an integration test. It sits next to the file it tests.
- **Integration**: real pieces wired together. Agents are replaced by saved answers. It sits in the package's `tests` folder.

Rules:

- When a test fails, fix the cause. If the only way to pass is a workaround, stop and ask the human. A workaround is anything that passes without fixing the cause: weakening or skipping a test, hardcoding a value, faking the broken part, or hiding an error.
- Take expected values from the spec, not from what the code returns.
- Assert exact results through the public interface.
- Watch a new test fail before it counts.
- Every feature has at least one integration test.
- Never say tests pass unless you ran them.
- Unit and integration tests pass before a branch merges into `dev`.
