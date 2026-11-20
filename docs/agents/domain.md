# Domain Docs

How the engineering skills should consume this repo's domain documentation.

## Layout

Single-context repo: one `GLOSSARY.md` and `docs/adr/` at the repo root.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root, if it exists. Read it before naming anything in an issue, a test, or a refactor proposal.
- **`docs/adr/`**: read ADRs that touch the area you are about to work in.

If these files don't exist yet, proceed silently. `/grill-with-docs` creates them when terms or decisions get resolved.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a test name, a refactor proposal), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary avoids. If a concept you need is missing from the glossary, note it for `/domain-modeling`.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding it.
