# Relay — Outstanding Items Chaser

## How to start

Download and extract the repository. Install Python 3.11 or 3.12.

**Windows** — Double-click `Start Relay.cmd` in the extracted folder.

**macOS or Linux** — Open a terminal in the extracted folder and run

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python relay.py
```

In the browser tab that opens, select Patry’s `Project 1 sample data.xlsx`. The overview should show 24 overdue items. The built-in writer works offline without an account.

## Artificial intelligence tools used

ChatGPT with Codex and Claude helped with design, programming, example emails, tests and documentation.

Relay’s built-in neural network learned from 12 example emails and selects an opening and a request. Relay fills in the item details from the workbook. Optional rewriting and reply suggestions support Gemini Nano, OpenAI, Claude, Gemini, Microsoft 365 Copilot, Ollama and compatible models.

## Libraries and ready-made code

- openpyxl reads and writes Excel files. NumPy runs the local network. The Microsoft Authentication Library handles optional Copilot sign-in.
- The main button adapts Dillion Verma’s [Interactive Hover Button](https://21st.dev/@dillionverma/components/interactive-hover-button). The grouping switch draws on [HonestUI’s animated tabs](https://21st.dev/@honestui/components/honest-animated-tabs).
- The browser tests use Node.js and jsdom with simulated model responses.
