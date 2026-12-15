# YT Anti-Repeat

Stub rozszerzenia do Brave (Chromium, Manifest V3) oznaczające na YouTube filmy, które już widziałeś w rekomendacjach.

## Stan

- `background.js` — ustawia domyślną wartość `enabled` przy instalacji.
- `content.js` — zbiera identyfikatory filmów z rekomendacji, zapamiętuje je w pamięci sesji i oznacza powtórki atrybutem `data-yt-anti-repeat`. Nie ukrywa jeszcze niczego wizualnie.
- `popup.html` / `popup.js` — przełącznik on/off zapisywany w `chrome.storage.sync`.

Do zrobienia: reguła CSS dla `[data-yt-anti-repeat]`, trwała historia obejrzanych (`chrome.storage.local`), obsługa `MutationObserver` dla doczytywanych rekomendacji.

## Instalacja (Brave)

1. Wejdź na `brave://extensions`.
2. Włącz **Developer mode**.
3. **Load unpacked** → wskaż katalog `extension/`.
4. Otwórz YouTube i sprawdź popup.
