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
- **Items** shows what's overdue, by project or by person. Mark something received and it leaves the list.
- **Emails** has the reminders, from friendly to firm. Change the subject or the wording, pick a shorter or warmer version, add a note, then approve. Once you've sent it yourself, mark it as sent and Relay waits for the configured interval before asking again.
- **Replies** takes a pasted reply and suggests which items it's about.
- **Person report** shows all work for one person across projects, even when a search filter is active. Download a standalone report or print it to a portable document file. Review it before sharing.
- **Export Excel** saves everything to a new copy of the workbook.

In **Settings**, change a number to preview the email count, holds, escalations, waiting items, upcoming items and two-week schedule. Select **Apply rules** to update the overview. On the original workbook, switching from 7 to 10 days reduces today's drafts from 13 to 9. Two are on hold in both cases. The 24 overdue items stay overdue until received or corrected. Changing the escalation threshold can change who gets copied without changing how many people need reminders. The heads-up window only changes **Due soon**. Changing it alone keeps draft approvals.

The forecast assumes each due email goes out, including held drafts once corrected, and nobody replies. Red segments show escalations. Export Excel to carry the rules to a new workbook. **Restore workbook rules** returns to the imported settings.

If something in the workbook is missing or wrong, Relay doesn't guess. Omar has nobody to escalate to, for example, so his email stays on hold and Relay tells you which cell to fill in.

## Where the AI comes in

Out of the box, a small neural network picks the opening and the request. It learned from 12 emails written for this project and runs without an account. It has a small vocabulary, so its emails sound alike.

### Connect a model

Open **Settings → Choose a model** or **Emails → Connect a model**. Relay connects directly to the service you select. It tests a short sample before changing the active connection. Use only Patry’s fictional data. Check workbook notes and your directions before sharing them.

- **OpenAI, Claude and Gemini** each have a link to their developer console. Paste a key for the selected service, select **Find available models** or type the model name, then **Test and connect**. Account access varies. Choose a text model that supports structured output. Provider billing may apply.
- **Ollama** uses a running local installation on port 11434. Choose an installed model with structured output support. No key is required.
- **Custom provider** connects to an administrator-configured Chat Completions endpoint with structured output. Set the environment variable `RELAY_CHAT_ENDPOINT` to the full trusted endpoint before launch. Use an encrypted address or a local loopback server. Confirm the displayed host before entering a key.
- **Microsoft 365 Copilot** uses Microsoft sign-in for licensed work or school accounts after organization setup. Relay uses the Microsoft Graph preview service, which can include workplace context. Personal accounts are unsupported. This option is disabled until configured.

### Microsoft administrator setup

For a local installation, register a Microsoft Entra public desktop application for work or school accounts with the redirect address `http://localhost`. Set `RELAY_MICROSOFT_CLIENT_ID` to the approved application identifier before launch. Do not enter a client secret. Install the dependencies listed in requirements.txt. Review Microsoft's [delegated permissions](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/chat/copilotconversation-chat) with your administrator. The service requires broad read permissions including mail, chats, files and meeting transcripts. If these permissions are inappropriate, keep the built-in writer. Microsoft sessions stay in server memory and expire within one hour. Disconnect to end the Relay session.

### Edit one email

In **Email editor**, type a request like “Keep the opening, but make the request more direct.” Press Enter to send or Shift + Enter for a new line. Refine the preview with follow-up messages, then select **Apply changes**. Review the draft and choose **Save edits** or **Approve**. To start fresh, use **Clear chat**. Each draft has its own conversation. The batch writer remains available for eligible drafts.

Chat requests include the current subject, opening, request, and up to four recent instructions. The editor leaves recipients, item lines and your added note in place. Your key stays in memory for this tab. Requests use your account and include item details and notes. Each email still requires approval.

Names, dates and items are copied from the workbook, and every email is checked for made-up dates, promises and threats. If the connected model slips, Relay tells it what to fix and tries once more. The checks aren't perfect, so read the email before you approve it.

## What it's built with

- **AI tools:** ChatGPT with Codex and Claude helped with the design, code, example emails, tests and docs.
- **Libraries:** openpyxl reads and writes Excel. NumPy runs the small network. The Microsoft Authentication Library supports Copilot sign-in.
- **Borrowed design:** the main button's hover effect is adapted from [Interactive Hover Button](https://21st.dev/@dillionverma/components/interactive-hover-button) by Dillion Verma. The project and person switch was inspired by the [HonestUI tabs](https://21st.dev/@honestui/components/honest-animated-tabs).

## Finding your way around the code

`engine/core.py` has the reminder rules. `engine/writer.py` is the small network, `engine/models.py` connects to model providers, and `engine/intelligence.py` checks the emails. The pages are in `public/`.

To run a test: `python tests/test_register.py "path/to/sample.xlsx"`. The provider tests use pretend replies.
