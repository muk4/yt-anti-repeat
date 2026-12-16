# Domain Docs

How engineering skills should read this repo's domain documentation.

## Before you start exploring, read

- **`GLOSSARY.md`** at the repo root, or
- **`GLOSSARY-MAP.md`** at the root if it exists: it points to one `GLOSSARY.md` per context. Read the ones relevant to the topic.
- **`docs/adr/`**: read the ADRs covering the area you are working in.

If any of these files is missing, **move on silently**. Do not report the absence, do not propose creating them ahead of time. The `/domain-modeling` skill (reachable through `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually crystallize.

## File structure

This repo is single-context:

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-....md
└── extension/
```

If a second bounded context appeared, migration to multi-context looks like this:

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          # system decisions
└── extension/
    ├── GLOSSARY.md
    └── docs/adr/                      # context decisions
```

## Use the glossary vocabulary

When the output names a domain concept (issue title, refactor proposal, hypothesis, test name), use the term from `GLOSSARY.md`. Do not drift toward synonyms the glossary explicitly avoids.

If the concept is missing from the glossary, that is a signal: either you are inventing language the project does not use (think again), or there is a real gap (note it for `/domain-modeling`).

## Report conflicts with ADRs

If your work contradicts an existing ADR, state it plainly instead of silently overriding:

> _Conflicts with ADR-0007 (...), but worth opening because..._
