# Code review

Run this process in subagents before pushing changes to a pull request.

## Process

1. Pin the fixed point to the PR base (`origin/main` in this repo) or the ref the user names. Collect the diff with `git diff origin/main...HEAD`, the commits with `git log origin/main..HEAD --oneline`, and untracked files with `git ls-files --others --exclude-standard`.
2. Find the spec from issue references in commits, the linked GitHub issue and its parent spec, through `gh`.
3. Run two subagents in parallel with fresh context:
   - Standards: compare the diff with `AGENTS.md` and the smell baseline from `.agents/skills/code-review/SKILL.md`. Documented repo standards override the baseline; skip rules enforced by tooling.
   - Spec: compare the diff with the issue and parent spec. Report missing or partial requirements, scope creep, and behaviour that is implemented but wrong, quoting the spec line for each finding.
4. Aggregate both reports under `## Standards` and `## Spec` without merging or reranking them. Number every finding so each can be referenced.
   - First push to a PR: fix findings that are right; state briefly why any finding is skipped.
   - Follow-up push to an existing PR: send the numbered findings to the user for approval and apply only the findings the user approves.
5. Close with one line: total findings per axis and the worst issue within each axis.

## Review text

- Findings, review replies and review comments are in English.
- Do not use en or em dashes in review text; use a plain hyphen.
- Cite file paths and line references. Distinguish hard violations from judgement calls and state only the missing or wrong behaviour.
