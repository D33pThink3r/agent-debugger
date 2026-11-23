# Live and replay run screen

Design draft for #1. A live run adds steps as they arrive. A replayed run uses the same screen and shows the recorded steps. An **AEN (agent execution node)** represents one step or other unit of the run. Terms used here:

- **Run mode:** **Live** or **Replayed**.
- **Run outcome:** **Solved** or **Failed**, when it is known. A live run has no outcome yet.
- **AEN result:** **Succeeded**, **Error**, or **Running** while a live step is in progress. An AEN with an Error result can appear in a solved run.

Sources:
- Layout: the sketch `Views_Components.pdf` (repo root, attached to #1) and #6.
- Decisions: Demir's comment on #1 (2026-11-23, 15:46), marked **(decided)** below. The comment says they are recorded in `docs/design-principles.md` under "Run screen decisions (issue #1)", but that section isn't on `main` yet.
- Items marked **(proposal)** are not stated in any ticket or decision and need team agreement.

[Glossary](../../GLOSSARY.md) · [Design principles](../design-principles.md)

## Decisions from #1

- **Icons:** Tabler Icons, each with a text label. Five AEN kinds: message, function call, command, edit, user input. Agent output uses the message icon.
- **Colour shows the result only**, not the kind:
  - Succeeded: `positive.7` with a check icon
  - Error: `negative.7` with an alert icon and the word **Error**
  - Running: `coral.8` with a loader
- **Layout:** three AENs side by side. Below the `sm` breakpoint, only the centre AEN shows.
- **Selecting:** clicking an AEN moves it to the centre, where it expands in place.
- **Live:** auto-follow only while the reader is on the newest AEN. Otherwise a **"N new steps →"** button jumps to the first unseen step.
- **Timeline placement** is decided in #13.

## Views and components

| Name | What it shows and does | Rule from the design principles | Ticket |
| --- | --- | --- | --- |
| App shell: navbar and footer | Navbar at the top and footer at the bottom, as on every page. | §1. Use `<header>`, `<nav>` and `<footer>` landmarks. | Sketch, #2, #4 |
| Run screen (view) | Brings together the app shell, run sidebar, run status and live badge, AEN row and timeline bar. Where the sidebar and live badge go on a laptop and a phone is open (#34). | §2. Overview first, details on demand. §1. Keep keyboard focus visible when the layout changes. | #1, #6, #34 |
| Run status and live badge | Shows the run mode (**Live** or **Replayed**) and the run outcome (**Solved** or **Failed**) when known. A live run shows a live badge with the step count. When the reader isn't on the newest AEN, a **"N new steps →"** button jumps to the first unseen step **(decided)**. A **Latest** link jumps to the newest step (#29). A run identifier or task name here is a **(proposal)**. | §1. Announce new steps in an `aria-live="polite"` region (`role="status"`). Keep the live badge static under `prefers-reduced-motion`. | #29 |
| Collapsible run sidebar | A list of runs, shown on both the run page and the comparison page. It collapses and expands from the keyboard. The open run is marked in the list. Each entry shows the task, run mode and outcome, and step count, all borrowed from #4 **(proposal)**. Filters for solved, failed and live (from #4), newest-first ordering, and starting collapsed as an overlay on a phone are each a **(proposal)**. | §1. Use a labelled `<button>` with `aria-expanded`, make collapse work with the keyboard, and return focus to the toggle when it closes. Put the runs in a real list. | #14, fields from #4 |
| AEN row | Three AENs side by side: the centre AEN, with the previous and next AENs faded on either side. Below `sm`, only the centre AEN shows **(decided)**. Live: auto-follow moves the newest step into the centre only while the reader is on the newest AEN **(decided)**. | §1. Faded outer AENs keep text contrast of at least 4.5:1. §1. No slide animation under `prefers-reduced-motion`. §4. Render only the visible AENs for long runs. | #6, #29 |
| Previous and next arrows | Move the centre to the neighbouring AEN. Below `sm` they are the main way to move between AENs. | §1. Labelled `<button>`s ("Previous step", "Next step") with targets of at least 24 × 24 CSS px that work from the keyboard. | #6 |
| AEN | Shows the step number, kind (Tabler icon and text label), duration, result and exit code. Colour shows only the result: **Succeeded** (`positive.7`, check), **Error** (`negative.7`, alert icon, the word **Error**), **Running** (`coral.8`, loader) **(decided)**. Clicking or activating an AEN by keyboard moves it to the centre, where it expands in place **(decided)**. Live and replayed runs use the same variants below. | §1. Colour alone is never enough: each result has an icon and text, and each kind has an icon and a label. §2. Icons always have a text label. | #6, #8–#12 |
| Centre AEN details | Shown inside the centre AEN, which expands in place **(decided)**. Shows the agent's stated reason only when the log has one. Highlights key output lines: non-zero exit codes, error and traceback lines, and failing test names. Highlights appear only on the centre AEN. Long content is cut off with **Show more** (#8, #11). A label such as **Output unavailable** shows when the log lacks a field. | §1. Highlights use a marker or label as well as colour. §2. Distinguish an Error result from a problem loading the output. | #7 |
| Full-screen AEN detail view | Opens from the centre AEN. Shows one AEN's full output, arguments and diff with no **Show more** cut-offs, as a full-screen view or modal. Long diffs scroll inside the view. | §1. Opens and closes from the keyboard. Focus moves into the view, and returns to the AEN on close. | #33 |
| Timeline bar | One tick per step, plus a position marker for the centre AEN. Clicking or dragging jumps to a step and makes it the centre AEN. Placement is decided in #13. | §1 and §3. Each tick has a hit area of at least 24 × 24 CSS px, a visible focus outline and a label on hover and focus. Position shows step order. Horizontal scrolling on a phone keeps the targets their size **(proposal)**. | #13 |
| Upload field feedback | Belongs to the import popup (#5), not to this screen. Shows the chosen file and any problem beside its field, for example "Couldn't read this file. Choose it again." | §2. Put the error and how to fix it beside the field. Use `aria-busy` while loading. | #5 |
| Undo toast | Only if the team adds a **Hide** action for AENs. No ticket asks for one yet. It would show which AEN was hidden and offer **Undo** to restore it in place. | §2. Undo over confirmation. Keep a keyboard-accessible Undo for about eight seconds and announce the change. | None yet |

Colours and spacing come from the shared Mantine theme (`frontend/src/theme.ts`). Measured against the page background `#faf9f5`, the result colours reach these contrast ratios: `positive.7` 4.71:1, `negative.7` 6.56:1, `coral.8` 6.21:1. All pass 4.5:1, but `positive.7` has the least margin, so check it again on the faded outer AENs.

## AEN kinds

Every kind uses the same result colours. The kind is shown by its Tabler icon and text label **(decided)**. The specific icon for each kind is a **(proposal)**.

| AEN kind | Proposed Tabler icon | Content | Ticket |
| --- | --- | --- | --- |
| Message | `message` | The text the AI printed. Long messages collapse. | #11 |
| Function call | `braces` | Tool name, arguments and returned value, shown as readable text. | #10 |
| Command | `terminal-2` | Command, output, stderr and exit code. Long output collapses with **Show more**. A non-zero exit is stated in text (for example "Exit code 1") as well as colour. | #8 |
| Edit | `pencil` | File path and the diff. Added and removed lines are marked with **+** and **−** as well as colour. | #9 |
| User input | `user` | Text a person typed, labelled **User input** and visually distinct from agent output. | #12 |
| Agent output | Same as message **(decided)** | Shown with the message icon. Whether the importer keeps agent output separate from message, and what label it gets, is open (#35). | #35 |

## States to sketch

The **Partial / still running** column covers live arrivals and gaps in recorded data. A replay can also have missing output.

| View or component | Empty | Loading | Error | Partial / still running | Ready |
| --- | --- | --- | --- | --- | --- |
| Run screen | Select a run | Loading run | Run unavailable, retry | Show available steps | AEN row and timeline available |
| Run status and live badge | No run selected | Loading run information | Status unavailable | Live badge with step count, no outcome yet; **"N new steps →"** when the reader is behind | Run mode and outcome visible |
| Collapsible run sidebar | No runs imported yet | Loading runs | Runs unavailable, retry | List the runs loaded so far | Runs listed, open run marked, expanded or collapsed |
| AEN row | No recorded steps | Loading steps | Steps unavailable, retry | New steps added at the end; auto-follow only on the newest AEN | Centre AEN with neighbours (only the centre below `sm`) |
| Previous and next arrows | Hidden with no steps | Disabled while loading | Disabled if steps are unavailable | Next enabled when a newer step arrives | Disabled only at the first or last step |
| AEN | No step to render | Placeholder while fetching a known step | **Error** result: `negative.7`, alert icon, the word **Error** | **Running** result: `coral.8` with a loader | **Succeeded** result: `positive.7` with a check; step number, kind, duration and exit code visible |
| Centre AEN details | No step selected | Loading the step's content | Content unavailable, retry | Show available fields and label missing ones | Expanded in place: stated reason (if any), content and highlights |
| Full-screen AEN detail view | Closed | Loading the full content | Content unavailable, retry; focus stays in the view | Show what has arrived for a running step | Full output, arguments and diff, scrolling inside the view |
| Timeline bar | No ticks | Loading timeline | Timeline unavailable | Ticks for the steps so far | All ticks selectable, position marker on the centre AEN |
| Upload field feedback (#5) | Choose a file | Reading file | Explain the problem beside the field | Report a partial import if returned | Run available to open |
| Undo toast (only with Hide) | Hidden | Hidden during initial load | Explain if the AEN could not be restored | Undo stays usable as live AENs arrive | Hidden AEN can be restored in place |

## Open questions

- **Sidebar and live badge placement:** where do they go on a laptop and on a phone? See #34.
- **Run sidebar fields (#14):** #14 names no fields. Are task, run mode and outcome, and step count from #4 the right fields, and is import date needed? Does the sidebar get the #4 filters? What order are the runs in? On the comparison page, does picking a run choose the left or the right side?
- **Importer data (#35):** does the importer keep **Agent output** separate from **Message**? How is **User input** stored? Which AEN kinds have a duration, result and exit code, and what do the others show in those places?
- **#1 wording:** #1 still lists four kinds. The decisions add **User input** as a fifth. Should #1's description be updated?
- **Hide and Undo:** does the team want a **Hide** action for AENs? The Undo toast applies only if it does.
- **Decisions file:** Demir's "Run screen decisions (issue #1)" section isn't on `main` yet. Once it's pushed, this draft should link to it.
