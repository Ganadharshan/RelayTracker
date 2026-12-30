# Relay • Outstanding Items Chaser

Relay is a single-user hackathon prototype for fictional records. Use the original Project 1 sample data.xlsx separately. It never sends mail.

## Open Relay 3.3

Extract the entire download into a **new folder**. On Windows with Python installed, double-click **Start Relay.cmd** inside the extracted folder. The launcher checks for dependencies, installs them in a local virtual environment if missing, and starts the copy beside it. On macOS or Linux use the terminal instructions below.

Use the **new tab** showing **Relay 3.3**. An older copy may still be listening on port 8765. In that case Relay opens another local address automatically. If the tab does not open, copy the address printed in the terminal. Do not reuse a bookmark or open index.html directly.

Load the workbook, choose **Overdue**, and type **Avery**. The original sample has four overdue items for Avery. The list updates as you type. **Search** and **Enter** also apply the text immediately. **Clear** restores the full list.

## Manual start

Extract this folder. Install Python 3.11 or 3.12 and open a terminal in the folder containing app.py. Use the following commands in Windows PowerShell.

```powershell
py -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe app.py
```

On macOS or Linux use the following commands.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

Load the supplied workbook in the newly opened Relay 3.3 tab. Keep the terminal open. Use Control + C to stop. For a fresh demonstration, start with an unused local workspace by setting the RELAY_HOME environment variable to a new folder before launching. This setting affects the project database only.

## Your first reminder

1. Choose the original Excel file or drag it onto the opening screen.
2. Click **Review drafts**. The first view shows one person. Use **Compare drafts** for a side-by-side view on a wide screen. **Next to review** skips held and completed drafts.
3. Edit the opening and request directly or use **Rewrite with my model**. Expand the checks to see why a draft needs attention. Save your edits or approve after reading the message.
4. Expand **Inspect source items** to mark work received. Use **Export Excel** to save the changed register. Use **Due soon** for upcoming dates and **Data issues** for incomplete records. **Activity** shows your previous actions and **Settings** controls the reminder rules. All four are visible in the navigation.

Change the appearance using the moon or sun in the header. The initial theme follows the device. The browser remembers your selection for this local address. Switching themes preserves your work and filters.

The dashboard and writing panel load only when needed. The scroll and pointer effects respect the operating system’s reduced motion setting. The app works without connecting an external model.

## Daily workflow

- **Overview** ranks projects by the sum of late days capped at 30 per item, priority points (20 high, 10 medium), five points per previous reminder up to 20, and 20 for a blocker. Invalid rows are excluded from ranking. This ranking never changes eligibility.
- **Overdue** shows the literal open and past-due count, including flagged rows. Group by person or project and expand the timeline. **Data issues** shows missing fields or contradictory dates. **Due soon** includes today and the configured window.
- **Drafts** combines eligible items per person at the highest stage. Multiple requesters are shown together and attributed to their own items. Waiting items are omitted. Missing escalation contacts block approval. Edit the opening and request, then save before switching cards. Subject, recipients, item facts and signature are locked. The checks catch common deadline language and stage errors. They cannot catch every unsupported statement. Read the entire draft before approval.
- **Replies** offers local keyword matching or optional OpenAI analysis. Only exact quotes with a matching reference or sufficient item terms are suggested. Confirm selected notes. A claim that something was sent never marks it received. Affected reviews are reset. Inspect notes in the timeline.
- **Settings** changes the interval, threshold and look-ahead window. Rebuilding resets drafts. Increase seven days to ten and inspect Yusuf Demir. **Activity** retains decisions.
- **Export Excel** saves receipt dates, notes and settings. Reopen the identical original file to restore its local review state. A changed file starts a separate workspace. The unencrypted local SQLite database in ~/.relay/work.sqlite retains imported fictional project files, activity and edits. Keep the original workbook, database and exported files outside the public repository.

## How the writer works

A small neural model learns four phrase choices from 12 handwritten English examples. It uses the reminder stage, internal or external audience, single or multiple items and presence of a blocker. It predicts an opening, singular or plural phrasing, a request and an optional explanation. It never generates recipients, dates or project facts. Its limited vocabulary is a tradeoff for running offline. No workbook records are used for training.

Open **Drafts → Writer results**. The app checks the remaining 12 combinations that were withheld from training against wording properties. It also checks each original local draft and compares its item lines with the register. Six deliberate error probes test the validators. These are artificial test strings, never added to the project workbook. The panel does not rate optional providers, manager edits or general writing quality. Each editor runs separate live checks. A reviewer still needs to read the full email.

After approval, **Copy approved draft** copies the text and addresses for review. Nothing is transmitted. To undo an approval, use **Reopen**. To resolve a hold, correct the indicated cells in Excel and open the updated copy.

 The local reply matcher uses keywords. Neither requires an account.

### Connect a writing model

Open **Drafts → Connect your model**. Choose one of the following.

- **OpenAI** requires a developer key and a model that supports structured chat responses. Enter the key in the connection dialog or set OPENAI_API_KEY privately before launching. The suggested model is gpt-4.1-mini. Usage may incur charges.
- **Ollama** uses a local server at 127.0.0.1 on port 11434. Start the service and install a chat model first.
- **LM Studio** uses a local server at 127.0.0.1 on port 1234. Load a chat model and start its server first.

For either local option, choose **Find local models** or type the exact model name. Use only a local server token if required. Choose a model that can follow instructions and produce structured responses. Test and connect sends a sample prompt without workbook content. A local endpoint can still use a cloud-backed model, so check your provider settings.

Choose a tone and describe your preference, for example “Keep this to two short sentences and thank them for their help.” Preview sends those instructions, the stage, audience type, item descriptions and blocking details to the selected service. Only use fictional material. Review the proposed opening and request. Choose **Keep original** or **Use this wording**. Accepting a suggestion fills the editor. Save or approve separately. Approval never sends mail.

The dialog key stays in tab memory and passes through the local server for each call. Disconnect or reload to clear it. Never save a key in source files. The connection applies to drafts only. Optional OpenAI reply analysis uses OPENAI_API_KEY from the server environment and RELAY_MODEL if set. Local reply matching works without credentials.

## Verify

Run the following in the configured Python environment using the original file location. On Windows, replace python with .venv\Scripts\python.exe.

```sh
python test_relay.py "path/to/Project 1 sample data.xlsx"
python test_actions.py "path/to/Project 1 sample data.xlsx"
python test_models.py "path/to/Project 1 sample data.xlsx"
python test_quality.py "path/to/Project 1 sample data.xlsx"
python test_register.py "path/to/Project 1 sample data.xlsx"
```

Expected baseline is 42 rows, 34 open, 24 overdue, 18 eligible items in 13 drafts, four waiting, two overdue with invalid data, four due soon, five later and one without a due date. Two drafts are held. Five rows have issues across these categories. OpenAI responses in the tests are simulated.

For optional interface tests, install jsdom version 24 in a development environment. Run the following commands from the project folder.

```sh
node test_search.cjs "path/to/Project 1 sample data.xlsx"
node test_theme.cjs "path/to/Project 1 sample data.xlsx"
```

## Interface credits

The live match count uses Maxwell Barvian’s [Number Flow](https://21st.dev/@barvian/components/number-flow), bundled from the [vanilla package](https://number-flow.barvian.me/vanilla) version 0.6.2. The bundled file contains the required third-party notices. They apply only to the included components. No package download is needed to run this control. Plain numbers are used for reduced motion or unsupported environments.

The project and person switch is an original implementation inspired by the [HonestUI tabs preview](https://21st.dev/@honestui/components/honest-animated-tabs). Design references included [Motion layout transitions](https://motion.dev/docs/react-layout-animations) and [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill). Search results change synchronously. The motion only illustrates changes.
