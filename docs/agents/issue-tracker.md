# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues in `muk4/yt-anti-repeat`. Use the `gh` CLI from the repo directory for every operation.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Pass multi-line bodies through a heredoc.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with `--label` and `--state` filters.
- **Sub-issue**: `gh issue create --parent <parent> ...` or `gh issue edit <parent> --add-sub-issue <child>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`. Without sub-issues put `Part of #<parent>` at the start of the child body.
- **Blocking**: native GitHub dependencies. `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`), not `#number` or `node_id`. When dependencies are unavailable, put `Blocked by: #<n>, #<n>` at the start of the child body. A ticket is unblocked when all blockers are closed.
- **Counting open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (open only; 0 means "ready to start"). `gh issue view <n> --json blockedBy` also returns closed ones, so filter: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Comment**: `gh issue comment <number> --body "..."`.
- **Labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`.
- **Close**: first `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an already closed issue `gh issue close --comment` drops the comment and still exits with code 0.

The repo comes from `git remote -v`; `gh` does the same automatically when it runs in a clone.

Only create issues in the user's repo. Before the first `gh issue create` in a session, check the target with `gh repo view --json nameWithOwner` and confirm with the user when it is not their repo.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set `yes` if the repo treats external PRs as feature requests; `/triage` reads this flag.)_

With `yes`, PRs go through the same labels and states as issues, via the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number>`, then `gh pr view <number> --comments` (outside a TTY `--comments` shows only comments, not the body) and `gh pr diff <number>`.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one numbering across issues and PRs, so `#42` may be either: check `gh pr view 42`, then `gh issue view 42` when it does not exist.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinder operations

Used by `/wayfinder`. A **map** is one issue with **children** as tickets.

- **Map**: issue with the `wayfinder:map` label and a body containing Notes / Decisions-so-far / Fog. `gh issue create --label wayfinder:map`.
- **Child ticket**: issue attached to the map as a GitHub sub-issue (see **Sub-issue**). When sub-issues are not enabled, add the child to the task list in the map body and put `Part of #<map>` at the start of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the dev leading it.
- **Blocking**: see **Blocking** in Conventions.
- **Frontier query**: open sub-issues of the map with no assignee and no open blocker, in map order; first wins. `gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`. Without sub-issues read the children from the map task list and drop those with an assignee or an open issue in the `Blocked by` line.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the first write in the session.
- **Resolve**: `gh issue comment <n> --body "<reply>"`, then `gh issue close <n>`, then a context pointer (gist + link) under the `## Decisions so far` heading in the map.
