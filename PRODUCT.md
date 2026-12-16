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

- Obecnie: content script na `youtube.com` zbiera identyfikatory filmów z rekomendacji, pamięta je w pamięci sesji i oznacza powtórki atrybutem `data-yt-anti-repeat`; nic nie jest jeszcze ukrywane wizualnie.
- Przełącznik on/off zapisywany w `chrome.storage.sync`; domyślnie włączony.
- Stos: waniliowy JS bez build stepu, brak frameworka i brak zależności runtime.
- Znane braki: brak reguły CSS dla oznaczeń, brak trwałej historii (`chrome.storage.local`), brak `MutationObserver` dla doczytywanych rekomendacji.
- Jawnie nierozstrzygnięte: dokładne progi i zasady powtarzalności (np. „co ile utworów może wrócić ten sam kawałek”, okno czasowe, rozróżnienie tej samej piosenki od innego uploadu/okładki/wersji) — użytkownik jeszcze tego nie ustalił.

## Brand Commitments

Nazwa: YT Anti-Repeat. Interfejs po angielsku, dokumentacja repo po polsku.

## Evidence on Hand

Brak materiałów marketingowych, danych czy referencji wizualnych. Nie wymyślaj ich.

## Product Principles

- Reguła musi odpowiadać temu, co użytkownik realnie zobaczył, a nie temu, co sugeruje struktura DOM YouTube.
- Domyślnie nie ukrywaj treści bez wiedzy użytkownika: oznaczaj jawnie, ograniczaj tylko w granicach ustawionej reguły.
- Progi są konfigurowalne i rozbudowywalne; dopóki nie są ustalone, traktuj je jako otwarte, nie jako założenia.
- Zero build stepu i minimalne uprawnienia: dodatek działa z plików, które można przejrzeć.
