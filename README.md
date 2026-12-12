# DATA BOT — Command Studio v2

Zero-dependency Node.js local AI studio connecting to Ollama and ComfyUI, paired with a built-in **Local Smart Engine** (math evaluator, CSV/JSON dataset analyzer, `/chart` visualizer, sandboxed HTML/SVG preview, and SSRF-safe web grounding).

## Quick Start

1. Install Node.js 18+ (`node server.js` requires no `npm install`).
2. Start the server:
   ```bash
   node server.js
   ```
   Open http://localhost:3000 in your browser.
3. Optional local AI engines:
   - **Ollama** (https://ollama.com):
     ```bash
     ollama pull qwen2.5:7b
     ollama pull qwen2.5-coder:7b
     ```
   - **ComfyUI**: Put a checkpoint (e.g. SDXL) in `ComfyUI/models/checkpoints` and start it on port `8188`. Set `CHECKPOINT=name` to pick a specific checkpoint.

## Key Capabilities

- **6 Workspace Modes:** AI Assistant, Coding Studio, Data & CSV Lab, Image Studio, Live Voice, and Translator.
- **Bot Studio Inspector:** Selectable Personas (`General Strategist`, `Senior Code Architect`, `Data & Math Analyst`, `Creative Director`, `Concise Executive`), editable system prompt, Temperature (`0.0–1.5`), Context Memory (`4K–32K`), ComfyUI tuning (`Steps`, `CFG`, `Negative Prompt`), Web URL Grounding (`/api/fetch-url`), and Dataset Inspector.
- **Power UX:** `Ctrl+K` Command Palette, `/` Slash Commands (`/analyze`, `/chart`, `/table`, `/json`, `/summarize`, `/explain`, `/fix`), drag-and-drop file ingestion, Desktop/Mobile sandboxed live HTML preview, user message Edit & Resend, and Markdown/JSON export.
