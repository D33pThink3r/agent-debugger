# Design principles for Mosaic

Summary of the course lectures in `lecture-slides/` (accessibility, UI and UX design, visualization, browser and user management). Read this before designing or building any screen, component or chart. Each rule below is from the lectures unless marked as our inference.

## 1. Accessibility (WCAG 2.1, level AA)

Swiss law (eCH-0059) and EU law (EN 301 549) both require WCAG 2.1. Aim for level AA.

- **Contrast:** text needs at least 4.5:1 against its background.
- **Colour alone is never enough.** Pair colour with an icon, a label or an underline.
- **Keyboard:** every control works with the keyboard alone. The focus outline stays visible.
- **Targets:** at least 24×24 CSS px (WCAG 2.2). Apple recommends 44×44 pt.
- **Semantics:** use `<nav>`, `<header>`, real lists, and `<button>` or `<a>` for clickable things. Headings in order. Informative images get `alt` text.
- **Motion:** respect `prefers-reduced-motion`. Pulsing or animated elements stop when the user asks.
- **Live updates:** announce new content with `role="status"`. Use `aria-busy` while loading.
- **Progressive enhancement:** the basic content works first, and JavaScript adds to it.

## 2. UI and UX design

- **Visual hierarchy:** the most important element is the most prominent (larger, higher, stronger contrast). People scan top-left first.
- **Gestalt grouping:** items that are close, alike, enclosed or connected read as one group. Use a region or a line to group, not spacing alone.
- **Icons:** few are universal, so put a text label next to each icon.
- **Feedback:** show progress after about 1 second. Beyond 10 seconds, show progress and a cancel option.
- **States:** design every state: empty, loading, error, partial, and the ideal. Example text: "No datasets yet", "Loading …", "Row 17 is not a number".
- **Error messages:** place them next to the field. Say what is wrong in plain language, and how to fix it.
- **Undo over confirmation:** an undo toast (about 8 seconds) usually beats a confirmation dialog.
- **Nielsen heuristics:** visibility of system status, user control and undo, consistency with standards, error prevention.
- **Dashboards:** start from the decision the reader makes. Put the most important thing first, with detail below. Give every number its context, and state the source and update time. Overview first, details on demand.
- **Avoid deceptive patterns.** Test with about five users; that finds most problems.
- **Design tokens:** define colours, spacing and type once, and reuse them. This is the basis of a design system.
- **You are not the user:** check with people who aren't us.

## 3. Visualization

- **Marks and channels:** items become marks (points, lines, areas). Channels encode values. Position is the most precise channel. Colour and shape are weaker.
- **Attribute types decide the encoding.** Categories (step kinds) get hue. Quantities (durations, line counts) get position or lightness.
- **Pre-attentive features:** one differing colour is found in under 250 ms. Two combined features (colour and shape) take longer.
- **Colour maps:** use viridis, not rainbow. Rainbow invents sharp bands that aren't in the data.
- **Small multiples:** one small chart per group, on shared scales, beats one crowded chart.
- **Honesty:** the chart must show what the eye measures. Bars start from zero, and scales aren't distorted.

## 4. Browser performance

- **Core Web Vitals:** LCP (loading), INP (responsiveness), CLS (layout stability). Measure them on the deployed site, not only locally.
- **Optimise:** fewer requests, caching, minification, code splitting.
- **Long lists (our inference):** render only the visible cards, since a run can have hundreds of steps. Exception: the provenance graph draws every node, because unmounting the focused node would lose the keyboard focus (§1); see graph decision 10.

## 5. Accounts and sessions (#36)

There are no user accounts. One shared demo login key (`DEMO_LOGIN_KEY`) logs anyone in, typed on `/login` or scanned from the poster's QR code (`/login#key=…`).

- **Only changes need a login.** Imports, and later agent messages, need one. Reading runs stays public, so a visitor can look around first.
- **UI:** the login page sits near the top, not centred, so the error under the field moves nothing (§4 CLS). The error says what is wrong and how to fix it, and the focus returns to the field (§2 error messages, §1 keyboard). Logged out, the import popup offers the login instead of tabs that would be refused (§2 Nielsen: error prevention). When a login ends during an import, the popup and the navbar switch back to "Log in" without a reload.

## Applied to the run screen

- Every step card has an icon **and** a text label. Error cards get a red border **and** an error icon.
- Timeline markers are at least 24 px and show a label on hover and focus.
- The live indicator stops pulsing under reduced motion. New steps are announced to screen readers.
- The screen has designed empty, loading, error and "still running" states.
- Long step lists render only the visible cards.
- Upload errors appear next to the field, in plain language.
- Hiding or removing a step uses an undo toast, not a confirmation dialog.
- Colours come from design tokens, and every colour pair meets 4.5:1 contrast.

## Run screen decisions (issue #1)

Sketch: `Views_Components.pdf` (run screen and comparison).

- **Icons:** Tabler Icons (`@tabler/icons-react`). Each AEN kind has its own icon with a text label next to it: message, function call, command, edit, user input. Agent output uses the message icon.
- **Colour shows the result, never the kind.** Tokens from `frontend/src/theme.ts`:
  - Success: `positive.7` border and a check icon.
  - Error: `negative.7` border, an alert icon and the word "Error".
  - Running (live runs only): `coral.8` border and a small loader.
- **Layout:** three AENs side by side (previous and next faded), centred in a band whose height depends only on the screen, so the arrows never move between steps. The band fills the room the screen leaves (at least 212 px), and the centre AEN fills the band, with its actions at the bottom (#13). The side AENs stay centred beside the arrows. The app's empty footer was removed in #13, so that room goes to the cards. A footer can be added back if a page needs one, as long as the run page still fills the screen without moving its controls. Below Mantine's `sm` breakpoint, only the centre AEN is shown, with Previous and Next buttons right under its fixed-height slot.
- **Click:** clicking an AEN moves it to the centre. The centre AEN shows a summary, not every detail, so it reads at a glance: a one-line summary, badges that count the key lines (each opens its lines), and a Reason toggle when the log has one. An edit's summary has two lines (#9): the file path, then the line range and counts.
- **Full content:** a "Full content" button on the centre AEN opens a popup with the reason, command or arguments, and output, with key lines highlighted. Previous and Next (side arrows, ← and → keys, or a bottom bar on a phone) move between steps inside it. On close, focus returns to the centre AEN's "Full content" button.
- **Live runs:**
  - While the user is on the newest AEN, each new step slides into the centre (about 200 ms). Under `prefers-reduced-motion` it switches without animation.
  - If the user has moved to an older AEN, the view stays put and a "N new steps →" button appears. It jumps to the first step not yet seen in the centre, and the count goes down as the user steps forward. A smaller "Latest" link jumps to the newest step. Auto-follow turns back on once the user reaches the newest step.
  - Each new step is announced in an `aria-live="polite"` region.
- **Timeline bar (#13):** under the AENs, as one Mantine `Slider` drawn as a wave. Sizes are in `TIMELINE` in `frontend/src/theme.ts`.
  - **Placement:** the bar sits under the AENs, near the cards it controls. On a phone it sits below Previous and Next, so those buttons stay where they were. On wider screens the arrows stay centred in the band (controls don't move).
  - **Wave:** thin bars mirrored around a hairline axis. Their heights are a Gaussian, `exp(−d²/2σ²)`, over the distance from the playhead, so where you are reads as the peak. Nothing in it is random. Bars before the playhead are ink, bars after it are faint, so progress through the run reads at once.
  - **Position marker:** the playhead (Slider's thumb) is a coral line through the wave with a round grip on top, and always matches the centre AEN. Clicking or dragging the wave jumps to that AEN. #13's "clicking a tick opens that step" means this: the step becomes the centre AEN, and its Full content stays one click away on the card. On the focused playhead, ← and → move one AEN, and Home and End jump to the first and last. The playhead and the wave glide to a new AEN (`motionDuration`), and don't animate under reduced motion.
  - **Results:** a strip under the wave has one segment per AEN, so the segments are the bar's ticks: one per step, plus the task's at the start in the hairline colour, since the task is an AEN you can move to. A step's segment is in its result's colour: green for success, red for error, and a grey for unknown (`unknownInk`, 3.4:1 on the canvas, so it meets the 3:1 for graphics). Each error also has a notch under its segment, the cue that isn't colour (§1: colour alone is never enough). The strip stays clear of the playhead.
  - **Window (phone, or a long run):** each step gets at least 24 px. When the run doesn't fit, the playhead stays in the middle and the wave slides under it. A sideways drag pans the wave, and the step under the playhead becomes the centre as you drag. A tap jumps to the tapped step. Edges with hidden steps fade out. An up or down swipe still scrolls the page.
  - **Labels:** step numbers sit under the strip every 1, 2, 5, 10 … steps, whichever leaves room between them. Numbers that would be cut at an end are left out. The step under the pointer, or the playhead's step while a keyboard has it focused, is named ("Step 14", "Task") in that row, over the numbers. Near an edge the name lines up with the edge, so it isn't cut. Slider's own floating label isn't used, because it would sit over the cards. The run overview names the step too, and screen readers hear the same text from the playhead.
  - **Run overview:** three panels under the timeline, set 24 px apart from it so they read as their own group (§2 dashboards: overview first, details in the cards).
    - **Current step:** the step's kind icon, "Step N of M", its kind, how far through the run it is, and a result badge. While the pointer is over the timeline, the panel shows the step under the pointer instead, titled "Under the pointer", and a line in the wave marks that step.
    - **Results:** one stacked bar, with each result's icon, word, count and share.
    - **Kinds:** the count of every AEN kind (edit, command, function call, message, and user input for the task), each with a neutral bar, because colour shows the result, never the kind. A kind the run doesn't have still shows, dimmed at 0, so runs compare at a glance.
    - On a phone the panels stack.
  - **Targets:** the wave and strip are one control about 100 px tall, and each step's part of it is at least 24 px wide (`stepMin`), so every step's target is at least 24 × 24 px (§1 Targets). The first and last AEN have only half a step inside the track, so the bar keeps 12 px of room at each end (half of 24 px), and a press there lands on that AEN. When a run doesn't fit at 24 px per step, the window slides instead. This is how the run screen meets "timeline markers are at least 24 px".
- **Run sidebar (#14):** after a macOS sidebar, rebuilt in Mantine. Sizes are in `SIDEBAR` in `frontend/src/theme.ts`.
  - **Where:** left of the run screen and the graph page (#46), and later the comparison (#20). Not on the run library, which lists the runs itself. Each run has its own address (`/runs/<id>`, #40), so choosing one in the sidebar opens it in place, as in a chat app's list of chats. On the graph page it opens that run's graph (`/runs/<id>/graph`).
  - **Open and closed:** as in Claude.ai's sidebar. The toggle sits at the far left of the navbar and stays there, open or closed, so it never moves. Open, the sidebar is a 280 px column from the left edge under the navbar (Mantine's `AppShell.Navbar`), and the page moves over. Closed, it takes no room, so the run gets the whole width. It slides in and out (`motionDuration`), without animation under reduced motion. Its list scrolls on its own. A wider screen remembers the choice between visits.
  - **Keyboard:** the toggle is a button with `aria-expanded`, so Enter and Space collapse and open it, and it keeps the focus. Its icon isn't universal, so its words ("Hide runs", "Show runs") show in a tooltip on hover and focus and are its accessible name (§2 icons). On a phone the tooltip is off, so a tap doesn't leave it over the open sidebar. Closed, the sidebar is `inert`, so Tab skips its runs and screen readers don't read them (§1).
  - **Compare (#20):** a "Compare runs" button will sit at the top of the sidebar, like "New chat" in a chat app's sidebar.
  - **Runs:** newest first, each with its name, then its result (icon and word) and step count, because runs of the same task share a name. The open run has a darker tint and the coral mark the navbar uses for the open page, so it never relies on the tint alone (§1). The list is a real `<ul>` in a `<nav>` named "Runs" (§1 semantics).
  - **Phone:** the open sidebar covers the whole page under the navbar. It closes with its toggle and once a run is chosen.
  - **Switching runs:** the sidebar stays mounted, so its list doesn't load again. The old run stays on screen, faded to the disabled opacity and out of reach, until the next one arrives, so the page doesn't empty and jump (§4 CLS).

### Command AEN decisions (#8)

Decided by Can, 2026-12-03; merged in !12. Each decision can be reopened: change it here and say why in the ticket that changes it.

| # | Question | Decision | Why | Rejected options |
|---|---|---|---|---|
| 1 | When is an output "long"? | Over **50 lines** | The longest output in a nebius run so far is 22 lines, so normal steps never collapse | 30 lines (would collapse normal steps), 100 (too much scrolling) |
| 2 | Which part stays visible? | The **first 20 and last 20 lines**; the middle collapses behind a button | The start says what the command did, and errors and tracebacks come at the end | Start only (hides the error), end only (hides what ran) |
| 3 | A key line in the hidden part | The output **starts expanded** when the hidden middle has a key line. Otherwise it starts collapsed, with a `Show 282 more lines` button | The popup scrolls to the first key line when it opens, so a hidden error would break that; a debugger never hides an error | Name the hidden key lines on the button (the auto-scroll would miss the error); scroll to the button (one more click to reach the error); keep only the hidden key lines visible (harder to build and to follow) |
| 4 | stderr | An optional `stderr` field on a step. The popup shows a "stderr" section, with an icon and a text label, only when the data has it. Never guessed from the output | Agents record stdout and stderr merged, and many tools write errors to stdout, so a guess would be shown as a fact | Leave it out; derive it with NLP or rules |
| 5 | Exit code 0 means Result "Success"? | Not in #8: needs its own ticket, because it changes how the importer derives a result (#38) | #8 only changes the command AEN | Change it in #8 |

### Function call decisions (#10)

Decided by Can, 2026-12-03. Each decision can be reopened: change it here and say why in the ticket that changes it.

| # | Question | Decision | Why | Rejected options |
|---|---|---|---|---|
| 1 | How does the card summarise a call? | **Two lines**: the tool name in monospace, then the named arguments (`Path …/memset.py · Line number 26`), or "No arguments" | The same shape as an edit's summary (#9), so the cards read alike (§2 consistency). The names say what a bare value like `26` means | One line with unnamed values; a sentence per tool ("Open … at line 26"), which needs a phrase for every tool |
| 2 | How are argument names shown? | **Readable words** from one helper, `getArgLabel` in `functionCall.ts`: `line_number` → "Line number". The names follow SWE-agent's, written out where it abbreviates (`dir` → "Directory") and spelled one way (`filename`, `file_name` → "File name") | Plain language, and the card and popup name an argument the same way | Raw SWE-agent names (`line_number`), which read like code |
| 3 | A long path on a narrow card | **One row**: only the longest value gives way, cut at the start like an edit's path, so the file name and short values like a line number stay visible. The full path is in Full content | Keeps decision 1's two lines; the part people look for stays readable | The path on its own line (a three-line card unlike the edit card) |
| 4 | The popup's call section | **"Tool and arguments"**: a description list (`Tool`, then each argument with its readable name), and below it, small and dimmed, **"As called:"** with the call as the agent wrote it | A list reads by name (§1: screen readers announce each name with its value). The raw call keeps the parser honest: a debugger shows what it changed | The raw call only (unnamed values); the list without the raw call (a parsing mistake would go unnoticed) |
| 5 | The output section of a function call | **"Returned value"**, and **"Nothing returned"** when it's empty. Both live in `KINDS` (`stepKinds.ts`), next to the kind's other names | A tool gives back a value, not a program's output, and the empty text matches the heading (§2 consistency) | "Output" and "No output" for every kind |
| 6 | Which lines of a returned value are key lines? | **The same lines that make `backend/result.py` set a step's result to Error**, kind by kind; both files point to each other. For every kind: `Usage: …`, and `No such file or directory` only at the end of a line, as a tool reports it (`cat: a.py: No such file or directory`, `awk: … (No such file or directory)`). For function calls only (`TOOL_ERROR_PATTERNS`): `File … not found`, `Directory … not found` and `No matches found`. #10 also anchored `No such file or directory` in the backend, so a file shown by `open` that mentions it isn't an error | A step marked Error should mark the line that says why, and a line should never be marked where the result doesn't say Error. In run 1 this marks the two error steps' lines and no line of any other step | Python errors only (an Error step with nothing marked); the tool errors for every kind (a command printing `File config.yaml not found` would be marked while its result says Unknown) |
| 7 | Is a search with no matches an error? | **Yes**, as the backend already counts it | The agent looked for something that isn't there, which is often where a run goes wrong; the result and the marked line agree | Not an error (would change the backend's result rule in a frontend ticket) |

**Already met before #10:** the icon and its text label ("ƒx Function call", `stepKinds.ts`) and the result colour with an icon and a word on the card (`AenFrame`, `ResultLabel`), so colour is never the only cue.

### Message decisions (#11)

Decided by Can, 2026-12-03. Each decision can be reopened: change it here and say why in the ticket that changes it.

| # | Question | Decision | Why | Rejected options |
|---|---|---|---|---|
| 1 | What does the card show? | **The message text as prose**, in the normal reading font, not monospace | A message is what the agent wrote for people to read, not code (§2 visual hierarchy: the type fits the content) | The first line in monospace, as the fallback showed before (the wrong font, and most of the message hidden) |
| 2 | When is a message "long"? | **More than 3 lines as rendered on the card**, cut with "…" by Mantine's `lineClamp` | Counted on screen, so it holds at any card width; three lines say what the message is about and keep the card's actions in place (§2 overview first, details on demand) | A character count (right at one card width, wrong at the next); a count of lines in the data (one long paragraph would never collapse); 5 lines (a taller card that pushes the actions down) |
| 3 | How does a long message expand on the card? | **A "Show more" / "Show less" toggle** in the card's actions, with a chevron and `aria-expanded`, styled like the Reason toggle | One disclosure convention on the card (§2 consistency), and screen readers hear whether the text is open (§1) | Only "Full content" (a popup just to read five lines) |
| 4 | When is the toggle shown? | **Only when the text is actually cut** | A button that changes nothing is noise (§2 Nielsen: minimalist design) | Always shown (simpler, but useless on short messages) |
| 5 | How does the popup show a message? | **Whole, never collapsed, at `READING_WIDTH`**, like the task | The popup is the details on demand (§2), and long prose needs a readable line length | The full popup width (long lines are hard to read); collapsed there too (hides text where the user asked for it) |
| 6 | Is Markdown in a message formatted? | **No: plain text, exactly as the agent wrote it**, backticks included; line breaks stay, so lists keep their lines. Only blank lines and spaces around the whole text are trimmed, on the card and in the popup alike, so both show the same words | A debugger shows what the agent produced, and plain text needs no parser that could get it wrong. Decided before SWE-chat (#17) brought real messages, so revisit if they read badly as plain text | Inline code (text between backticks) in monospace (a parser that is still not full Markdown); full Markdown through a library (a new dependency and its own styling) |

**Already met before #11:** the icon and its text label ("Message", `IconMessage` in `KINDS.message` in `stepKinds.ts`), drawn in the card's header by `AenFrame`, and the result as the border colour together with `ResultLabel` (an icon and a word), so colour is never the only cue.

### Graph decisions (#15, #46)

Decided by Can, 2026-12-04; decisions 1, 6, 7, 9, 10 and 11 changed for the graph page (#46), 2026-12-06. Each decision can be reopened: change it here and say why in the ticket that changes it.

| # | Question | Decision | Why | Rejected options |
|---|---|---|---|---|
| 1 | Where does the graph go? | **A page of its own, `/runs/<id>/graph`**, with the run sidebar, the timeline under the graph, and Full content. The run overview stays on the run screen. A **"Graph"** button (icon and label) at the right end of the run screen's heading row links to it, and a **"Steps"** button in the same spot links back. Both pages keep the centre AEN in the address as `?step=N` (0 is the task; a missing, out-of-range or non-number value opens on the task), replaced rather than pushed, so switching pages, a reload and a shared link open on the same step. Choosing a run in the sidebar stays on the graph page | The graph needs the screen's width and height to show more of a run; the timeline stays, so the two still stay in sync, and the address carries "where am I" between the pages. One button in one place on both pages (§2 Nielsen: consistency), and Back doesn't walk through every step | A Graph tab on the run screen (the run overview and the card band left the graph little room); a history entry per step |
| 2 | What does an edge mean? | A faint line for **"comes next"**, and a darker **file link** with an arrow from the step that last changed a file to each later step that opens, runs or edits it. "Comes next" is in the faint token (about 1.7:1), below the 3:1 for graphics, because the columns already show the order: the line only joins them. Anything that carries meaning on its own, such as a file link, meets 3:1 | A debugger asks which change an error builds on; the order alone is what the timeline already shows | Order only (says nothing the timeline doesn't); file links only (steps that touch no file float loose) |
| 3 | Which step touches which file? | The file in the step's output header (`[File: … (N lines total)]`, which SWE-agent prints after open, scroll, create and edit). An edit with no header works on the file that is open. A command names a file already seen (`python reproduce.py`, or `pytest tests/test_x.py::test_y`, where the file is the part before `::`). An edit **changes** its file unless its result is Error (rejected), so an edit with an Unknown result counts as a change; `create` changes it too. Everything else **uses** it. In `provenance.ts` | Read from what the agent printed, never guessed from the task. A rejected edit didn't change the file, so later steps don't build on it. Most edits not marked Error were applied, and a missing link hides more than an extra one shows | Parse paths from any text (a traceback names library files the agent never touched); count rejected edits as changes; count Unknown edits as uses (drops the links of applied edits whose result wasn't recorded) |
| 4 | How is it laid out? | **One column per AEN, in run order, and one lane per file**, in the order files are first touched; the task and the steps without a file in a **Run** lane on top. The lane names sit in a fixed column on the left that the graph slides under | Position is the most precise channel (§3), so the x axis is time, as on the timeline, and each file's history reads along its row | One row with links as arcs (they cross on a long run); an automatic layout such as dagre (a dependency, and position no longer shows time) |
| 5 | How do long links run? | A link to the next column is a curve. A longer one runs **down or up the gap after its source's column, along the gap above its target's lane, and into the target from above**, with rounded corners | It never runs through a node or a lane name, so every node stays readable; links from one change to several later steps share the gap and read as one line with several drops | Straight curves across the graph (they cut through lanes and nodes) |
| 6 | What does a node show? | **The title (16 px, weight 500) and the result on the first line, the kind's icon and label (14 px) on the second**, in a 140 × 52 px node with a 28 px gap between columns, so more of a run fits the graph page. Success and Error show their icon, and the border is the result's colour (`CARD_BORDER`), as on the cards. Unknown shows the dimmed word "Unknown" (12 px, so "Step 104" still fits beside it) and a neutral border, so it doesn't look like the task. The centre AEN has a 3 px coral ring, the playhead's colour; keyboard focus adds a flush 2 px outline, so the ring grows | Colour shows the result, never the kind, and is never the only cue (§1): the icon or the word carries it too. Bold on dozens of titles stops meaning anything. The ring is thicker than any border, so the centre reads by its shape as well | The kind as colour (breaks the run screen's rule); no result on Unknown nodes (they look like the task); 168 × 60 px nodes (fewer steps on screen); 136 px wide (cut a three-digit step's title beside "Unknown") |
| 7 | Where does a selected node's AEN show? | **The centre AEN's card beside the graph** (360 px wide), under it on a phone; the legend spans both, so their tops line up. Clicking a node (or Enter or Space) makes it the centre AEN, and the card and timeline follow. Clicking the centre node again opens its **Full content**. A **"Hide step" / "Show step"** button (icon and label, §2 icons) at the right end of the legend row, the same kind of button as "Steps" above it (§2 consistency), collapses the card, so the graph gets the full width; it stays in place either way and has `aria-expanded`, like the run sidebar's toggle. The choice is kept between visits, by the same hook as the sidebar's (`useRememberedOpen`) | The user stays on the graph while reading the step (§2 overview first, details on demand), and the details are one more click away, as on the card. A long run needs the width more than the card | Go to the run screen (leaves the graph); open Full content on every click (a popup for each step); a card that can't be hidden |
| 8 | Keyboard | **One tab stop**: only the centre node is in the tab order. ← → move one AEN and Home End jump to the ends, as on the playhead, and the focus follows. Full content opened from the graph returns the focus to the centre node when it closes, not to the card. Each node's accessible name says its step, kind, result, file and the steps it builds on ("Step 10, Command, Error, uses reproduce.py, builds on Step 9") | Tab passes a run of hundreds of steps in one press (§1 keyboard), and the graph reads without seeing it (§1 semantics) | Every node a tab stop (hundreds of presses to get past the graph) |
| 9 | Panning and zoom | When the centre moves, from anywhere, the graph **pans only when the centre node is cut off or closer than 32 px to a side** (`viewMargin`), then glides it to the middle (`motionDuration`, instantly under reduced motion), at the zoom the user chose. A clicked node therefore stays under the pointer. The page **opens fitted to the whole run** (zoomed in no further than 125 %, so a short run's nodes don't look oversized; the + button and a pinch go to 150 %), **but never below 75 %** (`GRAPH.minFitZoom`), where a node's title is still about 12 px and can be read. A run that doesn't fit at 75 % opens at 75 % with the centre AEN in the middle of the view. The **fit button** does the same. Zooming out with − or a pinch stops at 47 % (`GRAPH.minZoom`), where a 52 px node is still 24 px tall (§1 targets). The view never shows empty room the run doesn't fill: the start of a run sits at the left, and panning stops at the first and last AEN and lane. The zoom buttons sit in a row at the bottom of the lane names' column, in the app's hairline box, where they never cover a node. Under them, in the same box, the **zoom level** shows as a muted percentage (`75 %`, tabular figures), so + − Fit and a pinch show how far they went (§2 Nielsen: visibility of system status). It isn't a live region, because a pinch would announce every step. A wheel or trackpad pans; zooming takes a pinch or the + and − buttons | The graph and the timeline stay in sync (#15) without the graph moving under the pointer; a scroll over the graph never zooms it by surprise. The whole run is the overview (§2 overview first), and the floor keeps every node a target | Always centre the node (a clicked node jumps away); fill the lanes' height at 100 % or more (showed only a few steps of a run); fit down to 47 % (a run looked like a straight thin line with 7 px titles nobody could read); zoom out below 47 % (nodes under the 24 px target); 40 % (right for 60 px nodes, but a 52 px node is 21 px tall there); zoom on scroll |
| 10 | Rendering | React Flow loads **only on the graph page** (its own chunk, §4 code splitting), so the run screen doesn't wait for it. **Every node stays drawn**, also out of view | React Flow's culling unmounted the focused node while the graph panned to it, and the keyboard focus was lost (§1). A node is one small button and React Flow re-renders only nodes that change, so hundreds of steps stay light | `onlyRenderVisibleElements` (loses the focus on End) |
| 11 | Hover | **Hover syncs both ways**, through the page's one hovered AEN. The pointer over a node marks that step in the timeline's wave. The pointer over the timeline gives that node the hover tint and a dimmed 2 px ring, which the coral centre ring outranks | "Graph and timeline stay in sync" covers looking as well as choosing | Sync only the selection |

**States:** a run with only the task shows "This run has no steps" on both pages, and the graph has one node. A run where no step builds on another step's change to a file says so above the graph ("…so only the order is drawn"). If React Flow can't be loaded (such as after a redeploy replaced its file), the graph page says "The graph could not be loaded" with a Try again button that reloads the page, and the timeline keeps working. While React Flow loads, the page shows the card and says "Loading graph …" in a status line that is on the page before the message, so screen readers announce it (§1 live updates).
 The file-state panel (#16) can reuse it.

### Flag decisions (#22)

Decided by Can, 2026-12-06. Each decision can be reopened: change it here and say why in the ticket that changes it.

| # | Question | Decision | Why | Rejected options |
|---|---|---|---|---|
| 1 | What is a detector? | **A plain Python function** in `backend/flags.py`: a run's steps (with their results) go in, findings come out (detector id, evidence step positions, one-sentence summary). The detectors of #23 to #26 join `DETECTORS` | Testable without a database, and it can run again on any stored run | A class per detector (more code, nothing gained yet) |
| 2 | When do detectors run? | **On every `GET /api/runs/{id}/flags`**; a finding not stored yet is saved. A stored flag that today's detectors no longer find (a rule changed) **stays in the database with its verdict but isn't listed** | Runs imported before a detector existed get its flags too, a changed rule reaches every run without importing again, and the old verdicts stay as labelled data for measuring the detectors | At import only (old runs would never be checked); deleting flags a rule no longer finds (loses their verdicts); listing them (they no longer match the run's steps) |
| 3 | What identifies "the same flag"? | **Run, detector and evidence steps** (a unique constraint), not the summary. A finding found again keeps its verdict; only its summary is updated | Rewording a summary must not bring old flags back without their verdicts | Including the summary (every rewording loses verdicts) |
| 4 | The starter detector | **Error streak**: 3 or more consecutive steps whose result is Error. Run 1 gets 2 flags (steps 32–39 and 41–45) | Flags appear before #23 to #26 exist, and it is the rule-based baseline the error cascade detector (#26) is measured against | Every error step (25 flags on run 1, too noisy); no starter (nothing to see) |
| 5 | Where do flags show? | **A "Flags" panel under the run overview**, on the run screen only (#46: the graph page gives its room to the graph): what looks wrong, a button per evidence step that makes it the centre AEN, and the verdict | Overview first, details on demand (§2): the step's card holds the details | A third tab (evidence on another tab); only on the centre card (no overall list) |
| 6 | How is a verdict given? | **Confirm or Reject**, then the verdict in words with an icon and an **Undo** button. Saved at once | Undo instead of an "are you sure?" dialog (§2); the verdict never relies on colour (§1) | A confirmation dialog; toggle buttons that show the verdict only by their fill |
| 7 | Who may give a verdict? | **Logged-in users** (`PUT /api/flags/{id}/verdict` needs the login, like importing). Logged out, a "Log in to confirm or reject this flag" link replaces the buttons. Reading flags needs no login | A verdict changes stored data; the link prevents a refused click (§2 error prevention) | Anyone (anyone could overwrite verdicts) |

**States:** loading ("Loading flags …" in a status line already on the page), error (a message with Try again), empty ("No flags for this run: no detector found anything that looks like a failure"), and a failed save (a message under the buttons). A new verdict is announced in a status region (§1).

**For later tickets:** #23 to #26 add a function to `DETECTORS` and a name to `DETECTOR_LABELS` in `frontend/src/RunFlags.tsx`. #27 can read the same flags for its timeline markers. The verdicts in the `flags` table are the labelled data for measuring each detector's precision.

## Sources

Lecture slides in `lecture-slides/`: accessibility (9), UI and UX design (10), visualization concepts (11), browser and user management (7). The UI and UX lecture cites Nielsen Norman Group, Fitts (1954), and Bringhurst; the accessibility lecture cites WCAG 2.1 and 2.2.