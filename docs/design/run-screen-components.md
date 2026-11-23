# Live and replay run screen

Design draft for #1. A live run adds steps as they arrive. A replayed run uses the same screen and shows the recorded steps. An **AEN (agent execution node)** represents one step or other unit of the run. Terms used here:

- **Run mode:** **Live** or **Replayed**.
- **Run outcome:** **Solved** or **Failed**, when it is known. A live run has no outcome yet.
- **AEN result:** **Succeeded** or **Error**. An AEN with an Error result can appear in a solved run.

Layout follows the sketch in `Views_Components.pdf` (repo root) and #6. Items marked **(proposal)** are not stated in any ticket and need team agreement. [Glossary](../../GLOSSARY.md) · [Design principles](../design-principles.md)

## Views and components

| Name | What it shows and does | Rule from the design principles | Ticket |
| --- | --- | --- | --- |
| App shell: navbar and footer | Navbar at the top and footer at the bottom, as on every page. | §1. Use `<header>`, `<nav>` and `<footer>` landmarks. | Sketch, #2, #4 |
| Run screen (view) | Brings together the app shell, run sidebar, run status and live badge, AEN row and timeline bar. On a laptop the sidebar sits beside the AEN row. On a phone the centre AEN takes the full width and the neighbouring AENs shrink or hide behind the arrows **(proposal)**. | §2. Overview first, details on demand. §1. Keep keyboard focus visible when the layout changes. | #1, #6 |
| Run status and live badge | Shows the run mode (**Live** or **Replayed**) and the run outcome (**Solved** or **Failed**) when known. A live run shows a live badge with the step count, and **Still running** while waiting for the next step. A run identifier or task name in this area is a **(proposal)**. | §1. Announce new steps in an `aria-live="polite"` region (`role="status"`). Keep the live badge static under `prefers-reduced-motion`. | #29 |
| Collapsible run sidebar | A list of runs, shown on both the run page and the comparison page. It collapses and expands from the keyboard. The open run is marked in the list. Each entry shows the task, run mode and outcome, and step count, all borrowed from #4 **(proposal)**. Filters for solved, failed and live (from #4), newest-first ordering, and starting collapsed as an overlay on a phone are each a **(proposal)**. | §1. Use a labelled `<button>` with `aria-expanded`, make collapse work with the keyboard, and return focus to the toggle when it closes. Put the runs in a real list. | #14, fields from #4 |
| AEN row | Three AENs side by side: the centre AEN, with the previous and next AENs faded on either side. A live update adds the new step at the end without moving the centre AEN unless auto-follow is on (#29). | §1. Faded outer AENs keep text contrast of at least 4.5:1. §4. Render only the visible AENs for long runs. | #6, #29 |
| Previous and next arrows | Move the centre to the neighbouring AEN. | §1. Labelled `<button>`s ("Previous step", "Next step") with targets of at least 24 × 24 CSS px that work from the keyboard. | #6 |
| AEN | Shows the step number, kind, duration, result (**Succeeded** or **Error**) and exit code. Activating it by click or keyboard makes it the centre AEN and moves the timeline's position marker to it. Live and replayed runs use the same variants below. | §1 and §3. Pair each kind's colour with an icon and a text label. Show **Succeeded** with a check icon. Show **Error** with a red border, an error icon and the word **Error**. | #6, #8–#12 |
| Centre AEN details | Shown inside the centre AEN, not in a separate panel. Shows the agent's stated reason only when the log has one. Highlights key output lines: non-zero exit codes, error and traceback lines, and failing test names. Highlights appear only on the centre AEN. Shows a label such as **Output unavailable** when the log lacks a field. | §1. Highlights use a marker or label as well as colour. §2. Distinguish an Error result from a problem loading the output. | #7 |
| Timeline bar | One tick per step, plus a position marker for the centre AEN. Clicking or dragging jumps to a step and makes it the centre AEN. | §1 and §3. Each tick has a hit area of at least 24 × 24 CSS px, a visible focus outline and a label on hover and focus. Position shows step order. Horizontal scrolling on a phone keeps the targets their size **(proposal)**. | #13 |
| Upload field feedback | Belongs to the import popup (#5), not to this screen. Shows the chosen file and any problem beside its field, for example "Couldn't read this file. Choose it again." | §2. Put the error and how to fix it beside the field. Use `aria-busy` while loading. | #5 |
| Undo toast | Only if the team adds a **Hide** action for AENs. No ticket asks for one yet. It would show which AEN was hidden and offer **Undo** to restore it in place. | §2. Undo over confirmation. Keep a keyboard-accessible Undo for about eight seconds and announce the change. | None yet |

Use the shared Mantine theme for colours, spacing and type. Check foreground/background pairs against the **4.5:1** contrast target in the default, faded, selected and error states. The icons and colours below are proposals for review.

## AEN variants

| AEN kind | Proposed icon and kind colour | Content | Ticket |
| --- | --- | --- | --- |
| Message | Speech bubble, blue | The text the AI printed. Long messages collapse. | #11 |
| Function call | Braces, violet | Tool name, arguments and returned value, shown as readable text. | #10 |
| Command | Terminal prompt, slate | Command, output, stderr and exit code. Long output collapses with **Show more**. A non-zero exit is stated in text (for example "Exit code 1") as well as colour. | #8 |
| Edit | Pencil, teal | File path and the diff. Added and removed lines are marked with **+** and **−** as well as colour. | #9 |
| User input | Person, amber | Text a person typed, labelled **User input** and visually distinct from agent output. | #12 |
| Agent output (open) | To be decided | Open question. The team hasn't decided whether this is a separate AEN kind or how it should look. | None yet |

## States to sketch

The **Partial / still running** column covers live arrivals and gaps in recorded data. A replay can also have missing output.

| View or component | Empty | Loading | Error | Partial / still running | Ready |
| --- | --- | --- | --- | --- | --- |
| Run screen | Select a run | Loading run | Run unavailable, retry | Show available steps | AEN row and timeline available |
| Run status and live badge | No run selected | Loading run information | Status unavailable | Live badge with step count, **Still running**, no outcome yet | Run mode and outcome visible |
| Collapsible run sidebar | No runs imported yet | Loading runs | Runs unavailable, retry | List the runs loaded so far | Runs listed, open run marked, expanded or collapsed |
| AEN row | No recorded steps | Loading steps | Steps unavailable, retry | New steps added at the end | Centre AEN with neighbours available |
| Previous and next arrows | Hidden with no steps | Disabled while loading | Disabled if steps are unavailable | Next enabled when a newer step arrives | Disabled only at the first or last step |
| AEN | No step to render | Placeholder while fetching a known step | Error result shown with a red border, an icon and the word **Error** | Known kind with a pending or missing result | Step number, kind, duration, result and exit code visible |
| Centre AEN details | No step selected | Loading the step's content | Content unavailable, retry | Show available fields and label missing ones | Stated reason (if any), content and highlights visible |
| Timeline bar | No ticks | Loading timeline | Timeline unavailable | Ticks for the steps so far | All ticks selectable, position marker on the centre AEN |
| Upload field feedback (#5) | Choose a file | Reading file | Explain the problem beside the field | Report a partial import if returned | Run available to open |
| Undo toast (only with Hide) | Hidden | Hidden during initial load | Explain if the AEN could not be restored | Undo stays usable as live AENs arrive | Hidden AEN can be restored in place |

## Open questions

- **Sketch.** Is `Views_Components.pdf` Demir's final sketch? It is in the repo but not attached to #1. It shows no sidebar, timeline bar or live badge, so where do they go?
- **AEN kinds.** #1 lists four kinds, and #12 adds **User input**. Should #1 be updated to include it? Is **Agent output** a separate AEN kind, and if so, how should it look?
- **Run sidebar (#14).** #14 names no fields. Are task, run mode and outcome, and step count from #4 the right fields, and is import date needed? Does the sidebar get the #4 filters? What order are the runs in? On the comparison page, does picking a run choose the left or the right side? How does the sidebar behave on a phone?
- **Exit code.** #6 says all three AENs show an exit code. What do non-command AENs show there?
- **Phone layout.** How do the three-AEN row and the timeline fit at phone width?
- **Hide and Undo.** Does the team want a **Hide** action for AENs? The Undo toast applies only if it does.
- **Colours.** Do the proposed kind colours, the success green and the error red stay distinguishable and meet 4.5:1?
