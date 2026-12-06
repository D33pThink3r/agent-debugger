# Domain Docs

How the engineering skills should consume this repo's domain documentation.

## Layout

Single-context repo: one `GLOSSARY.md` at the repo root. ADRs go in `docs/adr/`, which doesn't exist yet. The decisions made so far are the decision tables in `docs/design-principles.md`.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root. Read it before naming anything in an issue, a test, or a refactor proposal.
- **`docs/design-principles.md`**: read the decisions that touch the area you are about to work in.
- **`docs/adr/`**, once it exists. `/grill-with-docs` creates it when a decision gets resolved.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a test name, a refactor proposal), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary avoids. If a concept you need is missing from the glossary, note it for `/domain-modeling`.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding it.
