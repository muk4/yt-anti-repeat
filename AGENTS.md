# yt-anti-repeat

Browser extension for Brave/Chromium (Manifest V3) that keeps YouTube's algorithm from looping the same music by skipping tracks you have already heard according to repeat rules.

- `extension/src/` - TypeScript sources; build to `extension/dist/`, and `npm run deploy-dev` copies it to `YTAR_EXTENSION_DEPLOY_DIR`, which is what loads in `brave://extensions` as unpacked. `npm run build`, `npm test`, `npm run check`, `npm run format`, `npm run verify`.
- `extension/test/` - Vitest tests for pure modules.
- `scripts/` - build and harness verifying the extension in Brave.

## Public repo

The repo is public. Before `git push`, check that the commit contains no sensitive data: API keys, tokens, passwords, private addresses or paths. If anything looks problematic, ask the user and wait for confirmation before pushing.

## Rules for agents

This file is the main source of agent rules in the repo. Detailed procedures live in linked files such as `docs/agents/`.

### No comments

Do not write comments in code or config files. Code and naming must explain themselves: if something needs a comment to be understandable, change the name or the structure instead.

Exception: tool directives such as `// biome-ignore lint/...: reason` or `// @ts-expect-error reason`. Use them only when nothing else works, always with a short reason and the narrowest possible scope (one statement, not a whole file).

This also applies to CSS, HTML and config files (`tsconfig.json`, `package.json`).

### No en or em dashes

Do not use the en dash (U+2013) or em dash (U+2014) in PR descriptions, review replies, issues, commit messages or other text outside the repository. Use a plain hyphen (-) instead. Repository files are checked and fixed automatically by `npm run check` and `npm run format`, excluding the `.agents/` and `.opencode/` tooling directories.

### Naming

- Booleans: is/has/can/should prefix (`isEnabled`, `hasSettings`), positive names. A method may be a yes/no verb (`settingsInclude(...)`).
- Numbers say what they measure: `listenedSeconds`, `skipAttempt`, `windowCount`, `thresholdPercentage`. Put the unit in the suffix only when it is unclear (`Ms`).
- Single letters only: `x`, `y`, `w`, `h`, `i`, `j` (plus `x0`/`x1`/`y0`/`y1`) and parameters of one-line lambdas.
- Abbreviations only from the list: `def`/`defs`, `dir`, `rng`, `ctx`, `el`, `gfx`. Spell the rest out (`deltaTime`, not `dt`).
- Collections in plural, maps as `valueByKey` (`historyByVideoId`, `bansByTarget`).
- Event callbacks as `onX`; other functions say what they do.
- Do not rename Chrome/DOM APIs, UPPER_CASE constants or storage keys.

### Functions

- One function, one job, within Biome limits (60 lines, cognitive complexity 15).
- If you want a section header inside a function, extract a function whose name says the same thing.
- No nested ternaries: use early `return`.

### Types

- No `any`, `as unknown as` or `as X` to silence the compiler. Write a type guard instead (`isRecord(value): value is Record<string, unknown>`). Allowed: `as const`, narrowing literals to a union, `event.target as Node` in the DOM.
- No tuples as data structures: use an object with named fields (`{ videoId, reason }`, not `[string, string]`).
- No sentinel strings in unions with classes: use a discriminated union with `kind`.
- No defensive checks for what types already guarantee, and no `try/catch` that only logs or rethrows.

### No duplication or dead code

- Before writing a helper, check `extension/src/shared/` and the existing modules.
- An expression repeated in three places becomes a function.
- Remove unused exports, parameters and branches; do not keep them just in case.

### Modules

- A file is one concept: a module together with its types and helpers. Several exports per file are fine when they change for the same reason.
- Export only what another file uses.
- Functions over stateless classes. A class only when it has state and a lifecycle.
- Types next to the code that uses them. A shared type file only for data contracts between modules (`Settings` used by the popup and the service worker).
- Named exports, no `export default` and no barrel files.
- No junk-drawer files (`utils`, `helpers`, `misc`): the file name says which concept it holds.
- A file with functions uses camelCase (`settings.ts`, `storage.ts`).
- Folders by role, not by kind: `extension/src/core/` holds the pure rules (no DOM, no `chrome.*`), `extension/src/shared/` holds contracts and adapters used by several entry points, entry points live directly in `extension/src/`, tests in `extension/test/`, tooling in `scripts/`. No folders such as `types/`, `interfaces/`, `utils/`.
- Do not extract part of a function into a separate file just to make it shorter: the logic belongs to the module it serves.

### Numbers and text

- Keep tuning values (thresholds, times, limits) in `DEFAULT_SETTINGS` under a name.
- Repeated UI text and storage keys also get a named constant when used more than once.

### Formatting and checks

- After every file edit, run `npm run format`.
- Before finishing the task, run `npm run check`, `npx tsc --noEmit`, `npm test` and `npm run build`.
- Verify the final artifact or deliverable itself, not only intermediate files or tool summaries.
- GitHub Actions runs those same checks on every push and pull request, plus `npm run verify` after installing Brave on the runner.

### Code review

Before pushing changes to a PR, run the code review process in subagents. Detailed rules are in `REVIEW.md`. For follow-up changes to an existing PR, send the numbered review findings to the user for approval and apply only the findings the user approves.

### Language

- The interface is localizable in English and Polish, with English as the fallback; the language follows the browser, never a setting.
- Every user-visible string goes into both `extension/_locales/en/messages.json` and `extension/_locales/pl/messages.json`; markup binds it with `data-i18n="key"`, and scripts read it through `translate` from `extension/src/shared/i18n.ts`.
- No user-visible text lives in script files; the popup markup may carry the English text as a startup fallback, and it must match the English locale entry. The two locale files always have the same keys with non-empty values.
- Everything else is in English: repository documentation, issue and PR titles and bodies, review replies, comments and commit messages.

### Concise descriptions

Covers PRs, comments, issues, commits, docs.

- Include only what the diff, tests, issue or attached media cannot show: the decision, deviation from spec, non-obvious risk, verification result, link to evidence.
- Never restate code, acceptance criteria or the work process. Verification is one line (commands, pass/fail); evidence is a link or the key field, not a dump.
- Default: PR in 1-3 sentences, demo comment as link + 1-2 lines of outcome. Specs, ADRs and playbooks may be longer, but every line must be a requirement or instruction.
- Test: if removing a sentence loses no information, remove it.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`muk4/yt-anti-repeat`, through the `gh` CLI). Details in `docs/agents/issue-tracker.md`.

### Issue attachments

Attach images and videos to issues, pull requests, and comments with the `gh` CLI `--attach` flag instead of committing them to the repository. Host other files shared through an issue, such as HTML mockups, as gists and link them from the issue.

### Triage labels

Five default triage roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Details in `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: `GLOSSARY.md` and `docs/adr/` at the repo root, created lazily by `/domain-modeling`. Details in `docs/agents/domain.md`.

### Demo videos

Recording and publishing a demo: `docs/agents/demo-video.md`. Read it before recording and follow its language rule.
