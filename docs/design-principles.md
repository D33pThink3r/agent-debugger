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
- **Long lists (our inference):** render only the visible cards, since a run can have hundreds of steps.

## 5. Accounts and sessions (later)

Sessions, passwords and passkeys matter only if we add user accounts. We don't need logins for the first milestone.

## Applied to the run screen (Q10)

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

## Sources

Lecture slides in `lecture-slides/`: accessibility (9), UI and UX design (10), visualization concepts (11), browser and user management (7). The UI and UX lecture cites Nielsen Norman Group, Fitts (1954), and Bringhurst; the accessibility lecture cites WCAG 2.1 and 2.2.