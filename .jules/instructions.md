# Jules — CogniGraph

**Read before any task:** [AGENTS.md](../AGENTS.md) and [CONTRACTS.md](../CONTRACTS.md).

## What `.jules/` is

| File | Role |
|------|------|
| `instructions.md` | **Authoritative** rules for Jules |
| `bolt.md` | Performance learnings |
| `palette.md` | Accessibility / UX learnings |
| `sentinel.md` | Security learnings (API keys, input validation) |

Journal files are append-only history. Entries dated before 2026-09 describe the retired v1 backend (now in `legacy/`) and do not apply to v2 code.

## Architecture (v2)

- **Fully client-side, no backend.** ES modules in `src/` are concatenated by `python3 build.py` into one file, `dist/index.html`, which is committed and served statically by Vercel.
- **Tests:** `node --test 'tests/*.test.mjs'` (no network, no key).
- **LLM:** optional. The user's own OpenRouter key is stored in browser localStorage and sent only to OpenRouter; without it Scenario uses a local keyword heuristic.

## Hard rules

1. Follow CONTRACTS.md: one shared scope after build (unique prefixed top-level names), no top-level side effects outside `src/main.js`, CDN allowlist only, no new dependencies.
2. **Rebuild and commit `dist/index.html`** with every `src/` change; CI fails on a stale bundle.
3. **Honesty stays:** evidence tiers, "not evidence" badges, the educational-not-medical disclaimer, and visible fallback when the LLM path fails.
4. **Secrets:** never log, persist elsewhere or send the OpenRouter key anywhere but the OpenRouter request.
5. **Scope:** edit only files required for the task; do not touch `legacy/`.

## Verification

- `python3 build.py && node --test 'tests/*.test.mjs'`
- If the UI changed: `python3 -m http.server 8765 --directory dist`, open `http://localhost:8765`, check every mode for console errors and a 390px-wide layout.

## Appending learnings

```markdown
## YYYY-MM-DD - Short title
**Learning:** ...
**Action:** ...
```
