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
- **Emails** has the reminders, from friendly to firm. Change the subject or the wording, pick a shorter or warmer version, add a note, then approve. Once you've sent it yourself, mark it as sent and Relay waits seven days before asking again.
- **Replies** takes a pasted reply and suggests which items it's about.
- **Person report** shows all work for one person across projects, even when a search filter is active. Download a standalone report or print it to a portable document file. Review it before sharing.
- **Export Excel** saves everything to a new copy of the workbook.

The rules come from the workbook's Settings tab. To wait 10 days between reminders instead of 7, change it there or on Relay's Settings page.

If something in the workbook is missing or wrong, Relay doesn't guess. Omar has nobody to escalate to, for example, so his email stays on hold and Relay tells you which cell to fill in.

## Where the AI comes in

Out of the box, a small neural network picks the opening and the request. It learned from 12 emails written for this project and runs without an account. It has a small vocabulary, so its emails sound alike.

Under **Emails → Connect OpenAI**, paste your key and an available model name that supports structured responses. Test the connection. In **Email editor**, type a request like “Keep the opening, but make the request more direct.” Press Enter to send or Shift + Enter for a new line. Refine the preview with follow-up messages, then select **Apply changes**. Review the draft and choose **Save edits** or **Approve**. To start fresh, use **Clear chat**. Each draft has its own conversation. The batch writer remains available for eligible drafts.

Chat requests include the current subject, opening, request, and up to four recent instructions. The editor leaves recipients, item lines and your added note in place. Your key stays in memory for this tab. Requests use your account and include item details and notes. Each email still requires approval.

Neither one gets to write the facts. Names, dates and items are copied from the workbook, and every email is checked for made-up dates, promises and threats. If OpenAI slips, Relay tells it what to fix and tries once more. The checks aren't perfect, so read the email before you approve it.

## What it's built with

- **AI tools:** ChatGPT with Codex and Claude helped with the design, code, example emails, tests and docs.
- **Libraries:** openpyxl reads and writes Excel. NumPy runs the small network.
- **Borrowed design:** the main button's hover effect is adapted from [Interactive Hover Button](https://21st.dev/@dillionverma/components/interactive-hover-button) by Dillion Verma. The project and person switch was inspired by the [HonestUI tabs](https://21st.dev/@honestui/components/honest-animated-tabs).

## Finding your way around the code

`engine/core.py` has the reminder rules. `engine/writer.py` is the small network, `engine/models.py` talks to OpenAI, and `engine/intelligence.py` checks the emails. The pages are in `public/`.

To run a test: `python tests/test_register.py "path/to/sample.xlsx"`. The OpenAI tests use pretend replies.
