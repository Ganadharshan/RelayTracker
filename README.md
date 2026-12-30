# Relay

Construction projects are always waiting on someone for a drawing, a report or a sign-off. Relay reads the project's Excel file, finds what's late, and writes one reminder to each person who owes something. You check every email before it goes anywhere. Relay can't send mail.

## Start it

You need Python 3.11 or newer.

**Windows:** double-click `Start Relay.cmd`.

**Mac or Linux:**

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python relay.py
```

A browser tab opens. Choose the Project 1 sample workbook and you should see 24 overdue items.

## A quick tour

- **Overview** plots every late item by project, and lists the work those items are holding up. Drag the slider under the chart to see the next two weeks if nobody replies.
- **Overview → Weekly project summary** covers each project, including projects without overdue items. It lists receipts for the seven days ending on the workbook date, overdue work, due dates from today through the next seven days and data issues. Copy or download the summary. It is independent of the shorter heads-up window.
- **Overview → Due today** opens the heads-up list. The original workbook has one item due today and three more in the next three days.
- **Items** shows what's overdue, by project or by person. Mark something received and it leaves the list.
- **Emails** has the reminders, from friendly to firm. Change the subject or the wording, pick a shorter or warmer version, add a note, then approve. Once you've sent it yourself, mark it as sent and Relay waits for the configured interval before asking again.
- **Replies** lets you choose a sender and paste their reply. Connect a model there to suggest updates or use local keyword matching. Review the item and quoted evidence before saving selected notes. Mark receipt separately once the work is actually received.
- **Person report** shows all work for one person across projects, even when a search filter is active. Download a standalone report or print it to a portable document file. Review it before sharing.
- **Export Excel** saves everything to a new copy of the workbook.

In **Settings**, change a number to preview the email count, holds, escalations, waiting items, upcoming items and two-week schedule. Select **Apply rules** to update the overview. On the original workbook, switching from 7 to 10 days reduces today's drafts from 13 to 9. Two are on hold in both cases. The 24 overdue items stay overdue until received or corrected. Changing the escalation threshold can change who gets copied without changing how many people need reminders. The heads-up window only changes **Due soon**. Changing it alone keeps draft approvals.

The forecast assumes each due email goes out, including held drafts once corrected, and nobody replies. Red segments show escalations. Export Excel to carry the rules to a new workbook. **Restore workbook rules** returns to the imported settings.

If something in the workbook is missing or wrong, Relay doesn't guess. Omar has nobody to escalate to, for example, so his email stays on hold and Relay tells you which cell to fill in.

## Where the AI comes in

Out of the box, a small neural network picks the opening and the request. It learned from 12 emails written for this project and runs without an account. It has a small vocabulary, so its emails sound alike.

### Use Gemini Nano without a key

1. Start Relay and open the workbook in a compatible desktop Chrome browser. If your default browser is different, open the local address from the terminal in Chrome.
2. Choose **Emails → Enable free AI** or **Settings → Choose a model → Gemini Nano**. Relay checks availability before setup. Confirm **Download and enable** if Chrome needs the model. The initial download needs internet access and may use several gigabytes. If the device is unsupported, the built-in writer remains available.
3. Type a change under **Email editor** or choose **Write all with Gemini Nano**. The batch writer processes one person at a time. It skips holds, unsaved changes and already reviewed drafts. Check each draft before approving. In **Replies**, use **Suggest with connected model** to match pasted text.
4. Use **Gemini Nano settings → Disconnect** to return to the built-in writer. Reconnect in each new tab. Chrome manages the model download.

No account or developer key is required for Nano. Chrome performs generation on the device. The Relay application server still handles workbook data, prompt preparation and validation. Run the included local launcher to keep that processing on the same computer. A failed rewrite keeps the current draft and never switches to a cloud provider. See [Chrome’s device requirements](https://developer.chrome.com/docs/ai/prompt-api#hardware_requirements).

### Connect a model

Open **Settings → Choose a model** or **Emails → Connect a model**. Relay connects directly to the service you select. It tests a short sample before changing the active connection. Use only Patry’s fictional data. Check workbook notes and your directions before sharing them.

- **OpenAI, Claude and Gemini cloud** each have a link to their developer console. Paste a key for the selected service, select **Find available models** or type the model name, then **Test and connect**. Account access varies. Choose a text model that supports structured output. Provider billing may apply.
- **Ollama** uses a running local installation on port 11434. Choose an installed model with structured output support. No key is required.
- **Custom provider** connects to an administrator-configured Chat Completions endpoint with structured output. Set the environment variable `RELAY_CHAT_ENDPOINT` to the full trusted endpoint before launch. Use an encrypted address or a local loopback server. Confirm the displayed host before entering a key.
- **Microsoft 365 Copilot** uses Microsoft sign-in for licensed work or school accounts after organization setup. Relay uses the Microsoft Graph preview service, which can include workplace context. Personal accounts are unsupported. This option is disabled until configured.

### Microsoft administrator setup

For a local installation, register a Microsoft Entra public desktop application for work or school accounts with the redirect address `http://localhost`. Set `RELAY_MICROSOFT_CLIENT_ID` to the approved application identifier before launch. Do not enter a client secret. Install the dependencies listed in requirements.txt. Review Microsoft's [delegated permissions](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/chat/copilotconversation-chat) with your administrator. The service requires broad read permissions including mail, chats, files and meeting transcripts. If these permissions are inappropriate, keep the built-in writer. Microsoft sessions stay in server memory and expire within one hour. Disconnect to end the Relay session.

### Compare wording

In **Emails**, choose an editable draft. The **Tone** slider switches immediately between Warm, Courteous, Neutral, Concise and Direct. These are local wording presets. The centre applies a neutral version. **Restore my wording** brings back the opening and request from before the preset, including unsaved manual or chat edits. The presets do not change the reminder stage, recipient, subject, item lines or personal note.

**Compare tones** shows two versions of the same email. Choose the wording on either side, or close the preview to leave the draft untouched. Save or approve separately. **Compare recipients** still shows two different emails for the demonstration.

### Edit one email

In **Email editor**, type a request like “Keep the opening, but make the request more direct.” Press Enter to send or Shift + Enter for a new line. Refine the preview with follow-up messages, then select **Apply changes**. Review the draft and choose **Save edits** or **Approve**. To start fresh, use **Clear chat**. Each draft has its own conversation. The batch writer remains available for eligible drafts. Gemini Nano retries unchanged wording once. If the retry repeats the draft, Relay keeps your work and explains what happened.

Chat requests include the current subject, opening, request, and up to four recent instructions. The editor leaves recipients, item lines and your added note in place. Cloud connections use your account. Developer keys stay in memory for this tab. Requests include item details and notes. Each email still requires approval.

Names, dates and items are copied from the workbook, and every email is checked for made-up dates, promises and threats. If the connected model slips, Relay tells it what to fix and tries once more. The checks aren't perfect, so read the email before you approve it.

## What it's built with

- **AI tools:** ChatGPT with Codex and Claude helped with the design, code, example emails, tests and docs.
- **Libraries:** openpyxl reads and writes Excel. NumPy runs the small network. The Microsoft Authentication Library supports Copilot sign-in.
- **Borrowed design:** the main button's hover effect is adapted from [Interactive Hover Button](https://21st.dev/@dillionverma/components/interactive-hover-button) by Dillion Verma. The project and person switch was inspired by the [HonestUI tabs](https://21st.dev/@honestui/components/honest-animated-tabs).

## Finding your way around the code

`engine/core.py` has the reminder rules. `engine/writer.py` is the small network, `engine/models.py` connects to model providers, and `engine/intelligence.py` checks the emails. The pages are in `public/`.

To run a test: `python tests/test_register.py "path/to/sample.xlsx"`. The provider tests use pretend replies.


Run the demonstration test from the project folder with Node.js and jsdom installed using `node tests/test_demo.cjs "path/to/Project 1 sample data.xlsx"`. This starts the local server, tests the four steps and checks the exported workbook in memory. The separate Nano test simulates the browser model.
