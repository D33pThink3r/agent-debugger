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
- **Layout:** three AENs side by side (previous and next faded), centred in a band of fixed height so the arrows never move between steps. Below Mantine's `sm` breakpoint, only the centre AEN is shown, with Previous and Next buttons right under its fixed-height slot.
- **Click:** clicking an AEN moves it to the centre. The centre AEN shows a summary, not every detail, so it reads at a glance: a one-line summary, badges that count the key lines (each opens its lines), and a Reason toggle when the log has one. An edit's summary has two lines (#9): the file path, then the line range and counts.
- **Full content:** a "Full content" button on the centre AEN opens a popup with the reason, command or arguments, and output, with key lines highlighted. Previous and Next (side arrows, ← and → keys, or a bottom bar on a phone) move between steps inside it. On close, focus returns to the centre AEN's "Full content" button.
- **Live runs:**
  - While the user is on the newest AEN, each new step slides into the centre (about 200 ms). Under `prefers-reduced-motion` it switches without animation.
  - If the user has moved to an older AEN, the view stays put and a "N new steps →" button appears. It jumps to the first step not yet seen in the centre, and the count goes down as the user steps forward. A smaller "Latest" link jumps to the newest step. Auto-follow turns back on once the user reaches the newest step.
  - Each new step is announced in an `aria-live="polite"` region.
- **Timeline bar:** placement (footer, under the AENs or above them) is still open and is decided in its own ticket (#13).

## Sources

Lecture slides in `lecture-slides/`: accessibility (9), UI and UX design (10), visualization concepts (11), browser and user management (7). The UI and UX lecture cites Nielsen Norman Group, Fitts (1954), and Bringhurst; the accessibility lecture cites WCAG 2.1 and 2.2.