# Issue tracker: GitHub

Issues i specyfikacje tego repo żyją jako GitHub issues w `muk4/yt-anti-repeat`. Do wszystkich operacji używaj `gh` CLI uruchamianego w katalogu repo.

## Konwencje

- **Utworzenie issue**: `gh issue create --title "..." --body "..."`. Wielolinijkowy body podawaj przez heredoc.
- **Odczyt issue**: `gh issue view <numer> --json number,title,body,labels,comments`.
- **Lista issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` z filtrami `--label` i `--state`.
- **Sub-issue**: `gh issue create --parent <rodzic> ...` albo `gh issue edit <rodzic> --add-sub-issue <dziecko>` (`gh` 2.94+). Starszy `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<rodzic>/sub_issues -F sub_issue_id=<child-db-id>`. Bez sub-issues wstaw `Part of #<rodzic>` na początku body dziecka.
- **Blocking**: natywne zależności GitHuba. `gh issue create --blocked-by <n>,<n> ...` albo `gh issue edit <dziecko> --add-blocked-by <bloker>` (`gh` 2.94+). Starszy `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<dziecko>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, gdzie `<blocker-db-id>` to numeryczne **database id** blokera (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`), nie `#numer` ani `node_id`. Gdy zależności nie są dostępne, wstaw `Blocked by: #<n>, #<n>` na początku body dziecka. Ticket jest odblokowany, gdy wszystkie blokery są zamknięte.
- **Liczenie otwartych blokerów**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (tylko otwarte; 0 oznacza „można startować”). `gh issue view <n> --json blockedBy` zwraca też zamknięte, więc filtruj: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Komentarz**: `gh issue comment <numer> --body "..."`.
- **Etykiety**: `gh issue edit <numer> --add-label "..."` / `--remove-label "..."`.
- **Zamknięcie**: najpierw `gh issue comment <numer> --body "..."`, potem `gh issue close <numer>`. Na już zamkniętym issue `gh issue close --comment` gubi komentarz i nadal kończy się kodem 0.

Repo wynika z `git remote -v`; `gh` robi to samo automatycznie, gdy działa w klonie.

Zakładaj issues tylko w repo użytkownika. Przed pierwszym `gh issue create` w sesji sprawdź cel przez `gh repo view --json nameWithOwner` i potwierdź z użytkownikiem, jeśli to nie jego repo.

## Pull requesty jako powierzchnia triage

**PRs as a request surface: no.** _(Ustaw `yes`, jeśli repo traktuje zewnętrzne PR-y jako zgłoszenia funkcji; `/triage` czyta tę flagę.)_

Przy `yes` PR-y przechodzą te same etykiety i stany co issues, przez odpowiedniki `gh pr`:

- **Odczyt PR**: `gh pr view <numer>`, potem `gh pr view <numer> --comments` (poza TTY `--comments` pokazuje tylko komentarze, nie body) oraz `gh pr diff <numer>`.
- **Lista zewnętrznych PR-ów do triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Komentarz / etykieta / zamknięcie**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub dzieli jedną numerację między issues i PR-y, więc samo `#42` może być jednym lub drugim: sprawdź `gh pr view 42`, a gdy nie istnieje, `gh issue view 42`.

## Gdy skill mówi „publish to the issue tracker”

Utwórz GitHub issue.

## Gdy skill mówi „fetch the relevant ticket”

Odczytaj je jak w **Odczyt issue** powyżej.

## Operacje wayfindera

Używane przez `/wayfinder`. **Mapa** to jedno issue z **dziećmi** jako ticketami.

- **Mapa**: issue z etykietą `wayfinder:map` i body zawierającym Notes / Decisions-so-far / Fog. `gh issue create --label wayfinder:map`.
- **Ticket-dziecko**: issue podłączone do mapy jako GitHub sub-issue (patrz **Sub-issue**). Gdy sub-issues nie są włączone, dodaj dziecko do task listy w body mapy i wstaw `Part of #<mapa>` na początku body dziecka. Etykiety: `wayfinder:<typ>` (`research`/`prototype`/`grilling`/`task`). Po przejęciu ticket jest przypisany do prowadzącego deva.
- **Blocking**: patrz **Blocking** w Konwencjach.
- **Zapytanie o frontier**: otwarte sub-issues mapy bez assignee i bez otwartego blokera, w kolejności mapy; pierwsze wygrywa. `gh api --paginate repos/{owner}/{repo}/issues/<mapa>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`. Bez sub-issues czytaj dzieci z task listy mapy i odrzuć te z assignee lub z otwartym issue w linii `Blocked by`.
- **Przejęcie**: `gh issue edit <n> --add-assignee @me`, pierwszy zapis w sesji.
- **Rozwiązanie**: `gh issue comment <n> --body "<odpowiedź>"`, potem `gh issue close <n>`, potem wskaźnik kontekstu (gist + link) pod nagłówkiem `## Decisions so far` w mapie.
