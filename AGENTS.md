# yt-anti-repeat

Rozszerzenie do Brave/Chromium (Manifest V3), które pilnuje, żeby algorytm YouTube nie zapętlał tej samej muzyki: docelowo samo pomija utwory już słyszane według reguł powtarzalności. Na razie repo ma build, ustawienia i popup; logika decyzji wchodzi kolejnymi ticketami.

- `extension/src/` - źródła w TypeScripcie; build do `extension/dist/`, i to ten katalog ładuje się w `brave://extensions` jako unpacked. `npm run build`, `npm test`, `npm run verify`.
- `extension/test/` - testy Vitest czystych modułów.
- `scripts/` - build i harness weryfikujący rozszerzenie w Brave.

## Publiczne repo

Repo jest publiczne. Przed `git push` sprawdź, czy commit nie zawiera danych wrażliwych: kluczy API, tokenów, haseł, prywatnych adresów czy ścieżek. Jeśli cokolwiek jest potencjalnie problematyczne, zapytaj użytkownika i poczekaj na potwierdzenie, zanim wypchniesz.

## Zasady dla agentów

Ten plik jest jedynym źródłem zasad agenta w repo.

### Bez komentarzy

Nie pisz komentarzy w kodzie ani w plikach konfiguracyjnych. Kod i nazewnictwo mają same się opisywać i być czytelne: jeśli coś wymaga komentarza, żeby było zrozumiałe, zmień nazwę albo strukturę kodu.

Wyjątek: dyrektywy dla narzędzi, np. `// biome-ignore lint/...: powód` albo `// @ts-expect-error powód`. Używaj ich tylko wtedy, gdy nie da się inaczej, zawsze z krótkim powodem i jak najwęższym zasięgiem (jedna instrukcja, a nie cały plik).

Dotyczy to też CSS, HTML i plików konfiguracyjnych (`tsconfig.json`, `package.json`).

### Bez półpauz i pauz

Nie używaj półpauzy (U+2013) ani pauzy (U+2014) nigdzie: w kodzie, tekstach UI, README, commitach i komentarzach do PR. Zamiast nich pisz zwykły myślnik (-).

### Puste linie

Formatter (Biome) nie dodaje pustych linii, więc trzymaj się tych zasad samodzielnie:

- pusta linia przed `return`, chyba że jest jedyną instrukcją w bloku,
- pusta linia przed i po wielolinijkowych blokach `if`/`for`/`while`/`switch`/`try`,
- pusta linia po grupie deklaracji `const`/`let`, przed dalszą logiką,
- bez pustej linii zaraz po `{` i zaraz przed `}`,
- puste linie dzielą funkcję na logiczne kroki, ale najwyżej jedna z rzędu.

### Nazewnictwo

- Bool: prefiks is/has/can/should (`isEnabled`, `hasSettings`), nazwy pozytywne. Metoda może być czasownikiem-pytaniem (`settingsInclude(...)`).
- Liczby mówią, co mierzą: `listenedSeconds`, `skipAttempt`, `windowCount`. Jednostka w sufiksie tylko gdy niejasna (`Ms`, `Pct`).
- Jedna litera tylko: `x`, `y`, `w`, `h`, `i`, `j` (oraz `x0`/`x1`/`y0`/`y1`) i parametry jednolinijkowych lambd.
- Skróty tylko z listy: `def`/`defs`, `dir`, `rng`, `ctx`, `el`, `gfx`. Resztę pisz w całości (`deltaTime`, nie `dt`).
- Kolekcje w liczbie mnogiej, mapy jako `valueByKey` (`historyByVideoId`, `bansByTarget`).
- Callbacki zdarzeń `onX`, pozostałe funkcje mówią, co robią.
- Nie zmieniaj nazw z API Chrome/DOM, stałych UPPER_CASE, kluczy storage ani pól kontraktu ze spec (`thresholdPct`, `maxWatchedPct`).

### Funkcje

- Jedna funkcja, jedno zadanie, w limitach Biome (60 linii, złożoność kognitywna 15).
- Jeśli kusi Cię nagłówek sekcji w funkcji, wydziel ją do funkcji, której nazwa powie to samo.
- Bez zagnieżdżonych ternary: funkcja z wczesnym `return`.

### Typy

- Bez `any`, `as unknown as` i `as X` dla uciszenia kompilatora. Zamiast rzutowania napisz type guard (`isRecord(value): value is Record<string, unknown>`). Dozwolone: `as const`, zawężanie literałów do unii, `event.target as Node` w DOM.
- Bez krotek jako struktur danych: obiekt z nazwanymi polami (`{ videoId, reason }`, nie `[string, string]`).
- Bez stringów-sentineli w uniach z klasami: unia z dyskryminatorem `kind`.
- Bez defensywnych checków na to, co gwarantują typy, i bez `try/catch`, który tylko loguje albo rzuca dalej.

### Bez duplikacji i martwego kodu

- Zanim napiszesz helper, sprawdź `extension/src/shared/` i istniejące moduły.
- Wyrażenie powtórzone w trzech miejscach staje się funkcją.
- Nieużywane eksporty, parametry i gałęzie usuwaj, nie zostawiaj ich na zapas.

### Moduły

- Plik to jedno pojęcie: moduł razem z jego typami i helperami. Kilka eksportów w pliku jest OK, jeśli zmieniają się z tego samego powodu.
- Eksportuj tylko to, czego używa inny plik.
- Funkcje zamiast klas bez stanu. Klasa tylko wtedy, gdy ma stan i cykl życia.
- Typy obok kodu, który ich używa. Wspólny plik typów tylko dla kontraktów danych między modułami (`Settings` używany przez popup i service worker).
- Named exports, bez `export default` i bez barrel files.
- Bez plików-worków (`utils`, `helpers`, `misc`): nazwa pliku mówi, jakie pojęcie zawiera.
- Plik z funkcjami camelCase (`settings.ts`, `storage.ts`).
- Foldery według domen, nie według rodzaju: `extension/src/shared/` trzyma kontrakty i adaptery używane przez kilka entry pointów, entry pointy leżą bezpośrednio w `extension/src/`, testy w `extension/test/`, narzędzia w `scripts/`. Bez folderów typu `types/`, `interfaces/`, `utils/`.
- Nie wydzielaj kawałka funkcji do osobnego pliku tylko po to, żeby był krótszy: logika trafia do modułu, do którego należy.

### Liczby i teksty

- Wartości do strojenia (progi, czasy, limity) trzymaj w `DEFAULT_SETTINGS` pod nazwą.
- Powtarzające się teksty UI i klucze storage też dostają nazwaną stałą, gdy pojawiają się więcej niż raz.

### Formatowanie i sprawdzanie

- Po każdej edycji plików uruchom `npm run format`.
- Przed zakończeniem zadania uruchom `npm run check`, `npx tsc --noEmit`, `npm test` i `npm run build`.

## Agent skills

### Issue tracker

Zgłoszenia żyją w GitHub Issues (`muk4/yt-anti-repeat`, przez `gh` CLI). Szczegóły w `docs/agents/issue-tracker.md`.

### Triage labels

Pięć domyślnych ról triage: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Szczegóły w `docs/agents/triage-labels.md`.

### Domain docs

Layout single-context: `GLOSSARY.md` i `docs/adr/` w korzeniu repo, tworzone leniwie przez `/domain-modeling`. Szczegóły w `docs/agents/domain.md`.
