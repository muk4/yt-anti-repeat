# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Osoby, które słuchają muzyki na YouTube (web w Brave/Chromium) i wpada w pętlę rekomendacji: ten sam utwór wraca kilka razy w krótkim czasie. Dodatek jest dla jednego użytkownika przeglądarki, nie dla zespołów.

## Product Purpose

Powstrzymać algorytm YouTube przed zapętlaniem tych samych utworów w rekomendacjach. Sukces: podczas jednej sesji odsłuchu ten sam kawałek nie wraca szybciej niż pozwala na to przyjęta reguła, a użytkownik nie musi ręcznie przewijać rekomendacji.

## Positioning

Reguły powtarzalności działające lokalnie na stronie YouTube, dopasowane do tego, co użytkownik faktycznie widział w rekomendacjach — bez zmiany konta, historii YouTube ani treści kanałów.

## Operating Context

- YouTube w przeglądarce Brave (Chromium, Manifest V3), dodatek ładowany jako unpacked w `brave://extensions`.
- Użytkownik słucha muzyki w tle i chce, żeby lista rekomendacji się zmieniała, a nie zapętlała.
- Konfiguracja przez popup rozszerzenia.

## Capabilities and Constraints

- Obecnie: TypeScript z jawnym krokiem budowania do `extension/dist/`, który wskazuje `manifest.json`. Ustawienia (próg, cooldown, limit okna, liczba prób) są przechowywane w `chrome.storage.local`, ale popup edytuje na razie tylko przełącznik główny.
- Brak jeszcze logiki decyzji: rozszerzenie nie wybiera ani nie pomija utworów, nie czyta stanu odtwarzacza i nie zapisuje historii.
- Stos: TypeScript, esbuild, Vitest; brak frameworka i brak zależności runtime.

## Brand Commitments

Nazwa: YT Anti-Repeat. Interfejs po angielsku, dokumentacja repo po polsku.

## Evidence on Hand

Brak materiałów marketingowych, danych czy referencji wizualnych. Nie wymyślaj ich.

## Product Principles

- Reguła musi odpowiadać temu, co użytkownik realnie zobaczył, a nie temu, co sugeruje struktura DOM YouTube.
- Domyślnie nie ukrywaj treści bez wiedzy użytkownika: oznaczaj jawnie, ograniczaj tylko w granicach ustawionej reguły.
- Progi są konfigurowalne i rozbudowywalne; dopóki nie są ustalone, traktuj je jako otwarte, nie jako założenia.
- TypeScript z jawnym krokiem budowania do artefaktu wskazywanego przez `manifest.json`; artefakt pozostaje przeglądalny, a minimalne uprawnienia zostają.
