# yt-anti-repeat

Rozszerzenie do Brave/Chromium (Manifest V3), które pilnuje, żeby algorytm YouTube nie zapętlał tej samej muzyki: docelowo samo pomija utwory już słyszane według reguł powtarzalności. Na razie repo ma build, ustawienia i popup; logika decyzji wchodzi kolejnymi ticketami.

- `extension/src/` — źródła w TypeScripcie; build do `extension/dist/`, i to ten katalog ładuje się w `brave://extensions` jako unpacked. `npm run build`, `npm test`, `npm run verify`.

## Publiczne repo

Repo jest publiczne. Przed `git push` sprawdź, czy commit nie zawiera danych wrażliwych: kluczy API, tokenów, haseł, prywatnych adresów czy ścieżek. Jeśli cokolwiek jest potencjalnie problematyczne, zapytaj użytkownika i poczekaj na potwierdzenie, zanim wypchniesz.

## Agent skills

### Issue tracker

Zgłoszenia żyją w GitHub Issues (`muk4/yt-anti-repeat`, przez `gh` CLI). Szczegóły w `docs/agents/issue-tracker.md`.

### Triage labels

Pięć domyślnych ról triage: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Szczegóły w `docs/agents/triage-labels.md`.

### Domain docs

Layout single-context: `GLOSSARY.md` i `docs/adr/` w korzeniu repo, tworzone leniwie przez `/domain-modeling`. Szczegóły w `docs/agents/domain.md`.
