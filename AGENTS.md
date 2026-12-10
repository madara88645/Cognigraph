# AGENTS.md

## Agent Memory (Notion)

This project uses Notion-based shared memory. Read before starting, write when finishing.

**On session start — READ:**
- Fetch Agent Live State: https://www.notion.so/373e0ffe8d2281888adef713bda70112
- Understand: current status, open tasks, last decision context, handoff note from previous agent.

**During session — WRITE (when relevant):**
- Key architectural decisions → add a row to Agent Log (type: decision)
- Leaving for another agent → add a row (type: handoff, required on incomplete work)
- Technical findings worth preserving → add a row (type: research)

**On session end — WRITE:**
- Update the "For next agent" section in Agent Live State
- If using Claude Code: Stop hook handles this automatically.
- Other tools: run `python "C:\Users\User\.claude\notion-memory-hook.py"`

NOTION_PROJECT_ID=325e0ffe8d228087aea7c2d88834c586
NOTION_LIVE_STATE_ID=373e0ffe8d2281888adef713bda70112
NOTION_LOG_DB_ID=88468cbb722348858ef8eb45a61cdf9b
NOTION_MEMO_ID=373e0ffe8d22817ab715f3a9ebfdd1e3

## Jules (Google Labs)

Before autonomous tasks, read [.jules/instructions.md](.jules/instructions.md). Files in `.jules/` named `bolt`, `palette`, and `sentinel` are learning journals only—not a refactor backlog.

## Project instructions (CogniGraph v2)

### Overview

CogniGraph v2 is a fully client-side 3D brain for learning cognitive neuroscience. There is **no backend**.
Source is small ES modules in `src/`; `python3 build.py` (stdlib only) concatenates them into **one file**, `dist/index.html`, which is committed and served by Vercel (`vercel.json`: no build step, `outputDirectory: dist`).

- Rules for the code (one shared scope after build, prefixed top-level names, no top-level side effects outside `src/main.js`, CDN allowlist, no new dependencies): **[CONTRACTS.md](CONTRACTS.md)** — read it before editing `src/`.
- `legacy/` is the retired v1 FastAPI/Brian2 backend, kept for reference only. It is not built, tested or deployed.

### Commands

| Task | Command |
|------|---------|
| Build | `python3 build.py` |
| Unit tests | `node --test 'tests/*.test.mjs'` (Node 22) |
| Serve locally | `python3 -m http.server 8765 --directory dist` → `http://localhost:8765` |
| Browser smoke (local only) | `node tests/smoke/smoke.mjs` |

### Gotchas

- **Always rebuild and commit `dist/index.html`** after changing `src/`. CI (`.github/workflows/v2-build-test.yml`) rebuilds and fails if the committed file differs.
- `dist/index.html` is body-only (no `<html>/<head>`) on purpose; it still opens from `file://`.
- No npm, no `package.json`, no bundler. Tests import the pure `src/` modules directly.
- The OpenRouter key is optional and lives **only in the browser's localStorage** (`cg.openrouter.key`), entered in the app's Settings. No server, no env var, no `.env`. Without a key, Scenario uses the local keyword heuristic. Unit tests never call the network.
- `tests/smoke/smoke.mjs` is not run in CI: it hard-codes the macOS Chrome path and needs the network (three.js + Google Fonts). It always runs the app in English, whatever the machine language (it passes `--lang=en-US` and stores `cg.lang = 'en'`).
- The app picks Turkish on a first visit when the browser language starts with `tr` (choice stored in `cg.lang`, Settings → Language). English is the source text; Turkish tables live in `src/lib/i18n-tr-*.js` (see CONTRACTS.md, Phase 6).
- Use `python3`, not `python`.

## Proje Özel Subagent'ları (Subagents)

v2'de backend yok; aşağıdaki roller mevcut kod tabanına göre tanımlıdır (ayrı belge dosyaları yoktur, kurallar [CONTRACTS.md](CONTRACTS.md)'dedir):

1. **`brain_3d`**: Three.js sahnesi, parselasyon ve Atlas modu (`src/brain/`, `src/modes/atlas.js`, `src/styles/1*.css`).
2. **`content_modes`**: Bilimsel içerik ve modlar — Pathways, Neurons, Scenario, Learn, Stroop lab, LLM istemcisi (`src/data/`, `src/modes/`, `src/llm/`, `src/learn/`, `src/lab/`).
3. **`qa`**: `node --test` birim testleri, `tests/smoke/` tarayıcı testi, `dist/index.html` ile build'in tutarlılığı.

Eski backend rollerinin (`backend_engineer`, `frontend_developer`, `qa_engineer`) belgeleri `legacy/docs/subagents/` altında yalnızca arşiv olarak durur.
