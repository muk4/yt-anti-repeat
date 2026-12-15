# Domain Docs

Jak skille inżynierskie mają czytać dokumentację domenową tego repo.

## Zanim zaczniesz eksplorować, przeczytaj

- **`GLOSSARY.md`** w korzeniu repo, albo
- **`GLOSSARY-MAP.md`** w korzeniu, jeśli istnieje: wskazuje po jednym `GLOSSARY.md` na kontekst. Czytaj te istotne dla tematu.
- **`docs/adr/`**: przeczytaj ADR-y dotyczące obszaru, w którym pracujesz.

Jeśli któregoś z tych plików nie ma, **idź dalej po cichu**. Nie zgłaszaj braku, nie proponuj tworzenia ich na zapas. Skill `/domain-modeling` (osiągalny przez `/grill-with-docs` i `/improve-codebase-architecture`) tworzy je leniwie, gdy terminy lub decyzje faktycznie się krystalizują.

## Struktura plików

To repo jest single-context:

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-....md
└── extension/
```

Gdyby pojawił się drugi bounded context, migracja na multi-context wygląda tak:

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← decyzje systemowe
└── extension/
    ├── GLOSSARY.md
    └── docs/adr/                      ← decyzje kontekstu
```

## Używaj słownika z glosariusza

Gdy wynik pracy nazywa pojęcie domenowe (tytuł issue, propozycja refaktoru, hipoteza, nazwa testu), użyj terminu z `GLOSSARY.md`. Nie dryfuj w kierunku synonimów, których glosariusz jawnie unika.

Jeśli pojęcia nie ma w glosariuszu, to sygnał: albo wymyślasz język, którego projekt nie używa (przemyśl), albo jest realna luka (odnotuj dla `/domain-modeling`).

## Zgłaszaj konflikty z ADR

Jeśli twoja praca przeczy istniejącemu ADR-owi, pokaż to wprost, zamiast po cichu nadpisywać:

> _Sprzeczne z ADR-0007 (…), ale warto otworzyć, bo…_
