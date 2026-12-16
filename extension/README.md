# YT Anti-Repeat

Rozszerzenie do Brave (Chromium, Manifest V3), które docelowo samo pomija utwory już słyszane na YouTube radio. Ten etap to szkielet: TypeScript, build, testy i przechowywanie ustawień.

## Budowanie

Wymaga Node.js 20+.

```
npm install
npm run build
```

Artefakt trafia do `extension/dist/` i to ten katalog ładuje się w przeglądarce.

## Testy

```
npm test
npm run typecheck
```

## Weryfikacja w przeglądarce

```
npm run verify
```

Buduje artefakt i uruchamia Brave na osobnym, tymczasowym profilu z załadowanym `extension/dist/`, po czym sprawdza service worker, popup, przełącznik, zapis ustawień i ich trwałość po restarcie przeglądarki. Nie dotyka profilu użytkownika.

## Instalacja (Brave)

1. `npm run build`.
2. Wejdź na `brave://extensions`.
3. Włącz **Developer mode**.
4. **Load unpacked** → wskaż `extension/dist/`.
5. Otwórz popup i sprawdź przełącznik.

## Stan

- `src/shared/settings.ts` - typ `Settings`, wartości domyślne i walidacja.
- `src/shared/storage.ts` - odczyt i zapis ustawień w `chrome.storage.local`.
- `src/background.ts` - przy instalacji usuwa osierocony klucz `enabled` z `chrome.storage.sync` i zakłada domyślne ustawienia.
- `src/popup.*` - przełącznik główny zapisany w ustawieniach.
- Strona YouTube nie jest jeszcze w ogóle dotykana: brak content scriptów i logiki decyzji.
