# ContextPack — AI Codebase Context Packer & Secret-Redacted Prompt Builder

Pack any folder, multi-file selection, or Git diff into a **clean, token-counted XML or Markdown prompt** for **Claude, ChatGPT, Cursor, Windsurf, and Gemini** — 100% locally inside your IDE, with **automatic API-key & secret redaction** before anything touches your clipboard.

## Why Developers Use ContextPack

- **Zero Secrets Leaked to LLMs:** Automatically scrubs OpenAI (`sk-proj-...`), Anthropic (`sk-ant-...`), GitHub (`ghp_...`), AWS (`AKIA...`), Google (`AIza...`), PEM private keys, and database URLs into `[REDACTED_BY_CONTEXTPACK]` and skips `.env` files automatically.
- **Claude-Native XML & Clean Markdown:** Outputs structured `<directory_tree>` + `<file path="...">` XML (or fenced Markdown) while honoring `.gitignore`, `node_modules`, and binary files.
- **Instant Token Budget Estimator:** Live status-bar token estimate for the active file and exact total token count on every bundle.
- **Smart Code Skeleton Compression (Pro):** Strips implementation bodies down to imports, exports, classes, types, and function signatures — cutting token consumption by **60–80%** so entire repositories fit inside 128k–200k LLM context windows.
- **1-Click Git Diff PR Context (Pro):** Packages `git status` + `git diff HEAD` with automatic secret scrubbing straight to your clipboard for instant AI code review.

## Free vs Pro

- **Free Forever:** Right-click any folder/files or active editor to copy clean XML or Markdown prompts to clipboard with directory tree, `.gitignore` filtering, binary skipping, token count, and automatic secret redaction.
- **Pro (TableSnap Studio All-Access Pass — ~~$29.99~~ **$9.99 Early-Bird Lifetime**, all 9 tools, 5 devices):** Smart Code Skeleton compression, Git Diff PR Context Packer, and full-repo `contextpack-bundle.xml` file exports. [Unlock All 9 Tools ($9.99 Lifetime)](https://tablesnap-license.tablesnap-studio.workers.dev/buy?src=contextpack_readme)

## Links

- Get All-Access Pro ($9.99 Early-Bird Lifetime): https://tablesnap-license.tablesnap-studio.workers.dev/buy?src=contextpack_readme
- Homepage: https://tablesnappro.xyz/contextpack.html
- Full TableSnap Studio Suite: https://tablesnappro.xyz/
- Source & Issues: https://github.com/dingrui19961202-web/contextpack-vsx
