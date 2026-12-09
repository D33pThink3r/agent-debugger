import {
  AppShell,
  createTheme,
  Progress,
  Table,
  Tabs,
  type MantineColorsTuple,
  type CSSVariablesResolver,
} from "@mantine/core";
import type { CSSProperties } from "react";
import type { PhaseKind } from "./api";

const coral: MantineColorsTuple = [
  "#fbf1ed",
  "#f6e0d8",
  "#edc5b7",
  "#e3a994",
  "#d88f75",
  "#cc785c",
  "#bd694d",
  "#a9583e",
  "#934830",
  "#783823",
];

const positive: MantineColorsTuple = [
  "#edf7ef",
  "#d9eedd",
  "#b8dfc0",
  "#94ce9f",
  "#75c285",
  "#5db872",
  "#419c58",
  "#2c7f45",
  "#1b6338",
  "#124d2a",
];

const negative: MantineColorsTuple = [
  "#fcecef",
  "#f8d7dd",
  "#efb0bb",
  "#e58797",
  "#d96478",
  "#c64545",
  "#b8324c",
  "#ab2242",
  "#9c1238",
  "#7d0c2b",
];

// Font weights for Mantine's fw prop and for styles: body text, a quiet emphasis such as a
// table header or a result word, and a strong one such as the app name in the navbar.
export const WEIGHT = { regular: 400, medium: 500, strong: 600 } as const;

// Named here because the tables' defaults below use them too.
const CANVAS = "#faf9f5";
const HAIRLINE_COLOR = "rgba(20, 20, 19, 0.12)";
// Named here because two of the colours below share it: the selected tint and the
// silhouette.
const SELECTED_TINT = "rgba(20, 20, 19, 0.07)";
// The space inside every table cell (the Table defaults below), and around anything that
// lines up with a table's cells, such as the end of the import popup's list of dataset runs.
export const TABLE_SPACING = { horizontal: "md", vertical: "sm" } as const;

// Theme colours as CSS, for props that take a colour, so no component types a variable
// name by hand. Each comes from the resolver below.
// The hairline as a fill, such as the task's segment on the timeline.
export const HAIRLINE_INK = "var(--mosaic-color-hairline)";
// Icons and marks that support text, such as a kind's icon in the run overview.
export const MUTED_COLOR = "var(--mantine-color-dimmed)";
// The default text colour, for a prop whose own default isn't the text colour.
export const TEXT_COLOR = "var(--mantine-color-text)";
// An unknown result: its ink in a chart, and its badge's background.
export const UNKNOWN_INK = "var(--mosaic-color-unknown)";
export const UNKNOWN_TINT = "var(--mosaic-color-unknown-tint)";
// Something that can't be used right now, such as the run page's old run while the next
// one loads.
const DISABLED_OPACITY = "var(--mosaic-disabled-opacity)";

// The props that put a part of the page out of reach while `active`: faded, and inert, so
// it can't be clicked, hovered or reached with Tab (§2 error prevention). The one way the
// app does it: a run that can't be picked for a comparison (#20), and the runs still shown
// while the next ones load.
export function outOfReach(active: boolean): {
  inert: boolean;
  style?: CSSProperties;
} {
  return active
    ? { inert: true, style: { opacity: DISABLED_OPACITY } }
    : { inert: false };
}

export const theme = createTheme({
  primaryColor: "coral",
  primaryShade: 8,
  black: "#141413",
  colors: { coral, positive, negative },
  spacing: {
    // 4 px: between lines that belong together, such as a card's detail rows, or a file
    // path and its note.
    xxs: "0.25rem",
    xs: "0.5rem",
    sm: "0.75rem",
    md: "1rem",
    lg: "1.5rem",
    xl: "2rem",
  },
  other: {
    canvas: CANVAS,
    surface: "#ffffff",
    hairline: HAIRLINE_COLOR,
    hoverTint: "rgba(20, 20, 19, 0.04)",
    // The open item in a list you navigate by, such as the run sidebar's open run: one step
    // darker than the hover tint, so the two read apart. In CSS as --mosaic-color-selected.
    selectedTint: SELECTED_TINT,
    // The dropzone's dashed border at rest, in CSS as --mosaic-color-drop-border. Darker
    // than the hairline, because a dashed line shows only half its ink and the zone must
    // read as a place to drop (§2 Gestalt grouping).
    dropBorder: "rgba(20, 20, 19, 0.28)",
    muted: "#5f5d58",
    // Ink for marks that are there but not in focus, such as the timeline's bars after the
    // playhead. In CSS as --mosaic-color-faint.
    faint: "rgba(20, 20, 19, 0.24)",
    // A large decorative shape behind content, such as the 404 page's "404": the selected
    // tint, darker than the hover tint so it reads as a shape, lighter than faint so the
    // marks on it stay apart. In CSS as --mosaic-color-silhouette.
    silhouette: SELECTED_TINT,
    // A neutral that still carries meaning, such as an unknown result in a chart: 3.4:1 on
    // the canvas, so it meets the 3:1 for graphics (§1). In CSS as --mosaic-color-unknown.
    unknownInk: "#8a8882",
    // The background of an unknown result's badge: as light as the hover tint, but its own
    // token, so changing the hover doesn't change the badge. In CSS as
    // --mosaic-color-unknown-tint.
    unknownTint: "rgba(20, 20, 19, 0.04)",
    // An AI concern (GLOSSARY: Concern): its ink, ochre, 5.3:1 on coral.0, 5.9:1 on white and
    // 5.4:1 on the wash below (§1 contrast). Not red, which means an error result (§2
    // consistency). In CSS as --mosaic-color-concern.
    concern: "#8A5A00",
    // The background of the AI concern badge, in CSS as --mosaic-color-concern-wash.
    concernWash: "#FDF3D7",
    // A control that can't be used right now, such as Previous on the first step. In CSS
    // as --mosaic-disabled-opacity.
    disabledOpacity: 0.5,
    // The app's one easing curve, also in CSS as --mosaic-easing.
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    // How long something that moves takes, in ms: the popups and the filter's indicator
    // read it here (useMotion in hooks.ts), and the timeline's playhead and bars in CSS as
    // --mosaic-duration-motion. 0 (in JS) or no transition (in CSS) when the user asks for
    // reduced motion.
    motionDuration: 200,
    // Hover colour changes are quicker, in CSS as --mosaic-hover-duration. Each CSS rule
    // that uses it turns it off under reduced motion.
    hoverDuration: "150ms",
    // The width of the app's own borders (the hairline, the dropzone), in CSS as
    // --mosaic-border-width.
    borderWidth: "1px",
    // The gap between a link and its underline (the navbar, a run's name in the run
    // library), in CSS as --mosaic-underline-offset. The coral mark of the open page, in CSS
    // as --mosaic-underline-thickness: the navbar link's thicker underline, the bar beside
    // the open run in the run sidebar, and the ring around a comparison's first divergence
    // (#20), all the same coral mark of where to look.
    underlineOffset: "6px",
    underlineThickness: "2px",
    // One step above the page's own layer: a control over a row's stretched link, and the
    // comparison's sticky column headers over its rows (#20). In CSS as --mosaic-z-raised.
    raisedLayer: 1,
    headerHeight: 64,
    // The navbar on the compact graph page (#56), with 14 px links: it scrolls away there,
    // so the graph gets the screen.
    compactHeaderHeight: 48,
    // The import popup's list of dataset runs scrolls inside a box this tall, so the popup
    // keeps one size while more runs load (§4 CLS): about seven runs, but never more than
    // the popup has room for on a short screen. In CSS as --mosaic-dataset-list-height. On a
    // phone the list fills the screen instead (DatasetRuns.module.css).
    datasetListHeight: "min(32rem, 60dvh)",
    // The login card's widest size, in CSS as --mosaic-login-width: room for the larger
    // text a laptop shows (SIZES in LoginPage.tsx).
    loginWidth: "32rem",
    // The login card's distance below the navbar: a share of the screen's height, between
    // the xl spacing and 8rem. In CSS as --mosaic-login-offset.
    loginOffset: "clamp(var(--mantine-spacing-xl), 12vh, 8rem)",
    // How much of the Flags panel the graph page leaves in view under the timeline, so the
    // page shows there is more below (#51): its heading row, as tall as "Hide flags" (a
    // compact-sm button, SECONDARY_BUTTON, 1.625rem in Mantine), with the panel's md
    // padding and border above and below. The gap above the panel takes the place of the
    // page's bottom padding. In CSS as --mosaic-flags-peek.
    flagsPeek:
      "calc(1.625rem * var(--mantine-scale) + 2 * var(--mantine-spacing-md) + 2 * var(--mosaic-border-width))",
    // The tallest the run screen's card row grows (Demir, #62: "the AENs shouldn't be huge"),
    // in CSS as --mosaic-run-row-max. Taller cards scroll inside their slot.
    runRowMax: "30rem",
    // The comparison's middle column (#20), between Run A's and Run B's cards: on a phone
    // only the row's icon, from sm its word under it. In CSS as --mosaic-comparison-mark and
    // --mosaic-comparison-mark-wide.
    comparisonMark: { phone: "2rem", wide: "6rem" },
    // A comparison's first divergence (#20): the coral accent, which marks where to look as
    // it marks the open page and the timeline's playhead. Ink 5.4:1 on its wash over the
    // canvas (§1 contrast). In CSS as --mosaic-divergence-ink and --mosaic-divergence-wash.
    divergence: {
      ink: "var(--mantine-primary-color-filled)",
      wash: "var(--mantine-primary-color-light)",
    },
  },
  components: {
    // A progress track on the warm hairline, not Mantine's cool grey.
    Progress: Progress.extend({
      styles: { root: { backgroundColor: HAIRLINE_INK } },
    }),
    // The defaults of every table, not only the tables of runs: a new table gets them too.
    // Today the only tables are the run library and the import popup's dataset runs, which
    // look alike this way. Headers are quieter than the values below them, so the two rows read apart, and sit on
    // the page's canvas colour (§2 visual hierarchy).
    Table: Table.extend({
      defaultProps: {
        verticalSpacing: TABLE_SPACING.vertical,
        horizontalSpacing: TABLE_SPACING.horizontal,
        borderColor: HAIRLINE_COLOR,
      },
      styles: {
        thead: { backgroundColor: CANVAS },
        th: { fontWeight: WEIGHT.medium, color: "var(--mantine-color-dimmed)" },
      },
    }),
    // The line under the tabs is the app's hairline, not Mantine's cool grey. Mantine sets
    // --tab-border-color on the list element itself, so it is overridden there.
    Tabs: Tabs.extend({
      styles: {
        list: { "--tab-border-color": HAIRLINE_COLOR } as CSSProperties,
      },
    }),
    // The same for the header's line and the run sidebar's edge: Mantine sets
    // --app-shell-border-color on the AppShell's root.
    AppShell: AppShell.extend({
      styles: {
        root: { "--app-shell-border-color": HAIRLINE_COLOR } as CSSProperties,
      },
    }),
  },
});

export const resolver: CSSVariablesResolver = (theme) => ({
  variables: {
    "--mosaic-easing": theme.other.easing,
    "--mosaic-hover-duration": theme.other.hoverDuration,
    "--mosaic-duration-motion": `${theme.other.motionDuration}ms`,
    "--mosaic-border-width": theme.other.borderWidth,
    "--mosaic-underline-offset": theme.other.underlineOffset,
    "--mosaic-underline-thickness": theme.other.underlineThickness,
    "--mosaic-z-raised": String(theme.other.raisedLayer),
    "--mosaic-disabled-opacity": String(theme.other.disabledOpacity),
    "--mosaic-dataset-list-height": theme.other.datasetListHeight,
    "--mosaic-login-width": theme.other.loginWidth,
    "--mosaic-login-offset": theme.other.loginOffset,
    "--mosaic-flags-peek": theme.other.flagsPeek,
    "--mosaic-run-row-max": theme.other.runRowMax,
    "--mosaic-comparison-mark": theme.other.comparisonMark.phone,
    "--mosaic-comparison-mark-wide": theme.other.comparisonMark.wide,
    "--mosaic-divergence-ink": theme.other.divergence.ink,
    "--mosaic-divergence-wash": theme.other.divergence.wash,
  },
  light: {
    "--mantine-color-body": theme.other.canvas,
    "--mantine-color-dimmed": theme.other.muted,
    "--mantine-color-error": "var(--mantine-color-negative-8)",
    "--mosaic-color-hover": theme.other.hoverTint,
    "--mosaic-color-selected": theme.other.selectedTint,
    "--mosaic-color-hairline": theme.other.hairline,
    "--mosaic-color-faint": theme.other.faint,
    "--mosaic-color-silhouette": theme.other.silhouette,
    "--mosaic-color-unknown": theme.other.unknownInk,
    "--mosaic-color-unknown-tint": theme.other.unknownTint,
    "--mosaic-color-concern": theme.other.concern,
    "--mosaic-color-concern-wash": theme.other.concernWash,
    "--mosaic-color-surface": theme.other.surface,
    "--mosaic-color-drop-border": theme.other.dropBorder,
    // A diff line: the line's wash, its +/- sign, and the stronger mark on its changed words.
    // Text 10:1 or more on the marks and 16:1 on the washes, signs 6.6:1 or more.
    "--mosaic-diff-removed-wash": "var(--mantine-color-negative-0)",
    "--mosaic-diff-removed-sign": "var(--mantine-color-negative-8)",
    "--mosaic-diff-removed-mark": "var(--mantine-color-negative-2)",
    "--mosaic-diff-added-wash": "var(--mantine-color-positive-0)",
    "--mosaic-diff-added-sign": "var(--mantine-color-positive-8)",
    "--mosaic-diff-added-mark": "var(--mantine-color-positive-2)",
  },
  // Opaque, so a diff line looks the same on any dark surface. With Mantine's dark text
  // (dark.0): 4.8:1 or more on the marks, 8.2:1 or more on the washes; signs 5.8:1 or more.
  dark: {
    "--mosaic-diff-removed-wash": "#3b1f26",
    "--mosaic-diff-removed-sign": "var(--mantine-color-negative-3)",
    "--mosaic-diff-removed-mark": "#6b2a3a",
    "--mosaic-diff-added-wash": "#1d3324",
    "--mosaic-diff-added-sign": "var(--mantine-color-positive-3)",
    "--mosaic-diff-added-mark": "#2c5a3a",
  },
});

// Shared style values that are not Mantine props.
// Long lines wrap anywhere, so a path or URL never forces a sideways scroll. .taskName in
// RunTableParts.module.css has the same rule from sm: keep the two in step.
export const WRAP = {
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
} as const;
// Short values that stay on one line, such as a result or a date in a table.
export const NOWRAP = { whiteSpace: "nowrap" } as const;
// A control at its own width at the start of a column, not stretched across it, such as a
// SegmentedControl in a Stack.
export const ALIGN_START = { alignSelf: "flex-start" } as const;
// Digits of equal width, so numbers and times line up and don't shift as they change.
export const TABULAR = { fontVariantNumeric: "tabular-nums" } as const;
// Long prose stops here (#12: readable line length). About 80 characters, because 1ch is
// wider than an average letter.
export const READING_WIDTH = "64ch";
// Code meant for reading at length (the popup): 13/20 instead of Mantine's 12px.
// The line height is also the row height of the popup's section headers.
export const CODE_TEXT = { size: 13, lineHeight: "20px" } as const;
// One icon size and stroke for small icons next to text.
export const ICON = { size: 16, stroke: 1.5 } as const;
// A small icon before text that may wrap, in a row aligned to flex-start: it keeps its size
// and sits centred on the first line instead of the middle of the text. 1lh is the line
// height the icon inherits from its row, so this works for any text size.
export const ICON_AT_FIRST_LINE = {
  flexShrink: 0,
  marginTop: `calc((1lh - ${ICON.size}px) / 2)`,
} as const;
// Secondary buttons: a raised surface with a hairline reads as clickable (§2 Nielsen: consistency with standards),
// while the red badges stay the loudest thing on the card. Icons take the muted role.
// Also the buttons beside a run's heading and the graph's card toggle, so every secondary
// button on a run's pages looks the same and none outweighs the run's title.
export const SECONDARY_BUTTON = {
  variant: "default",
  size: "compact-sm",
  fw: WEIGHT.medium,
} as const;
export const MUTED_ICON = { ...ICON, color: MUTED_COLOR } as const;
// A merged flag's severity marks (#62): bold and larger than ICON, like a warning sign, so
// three narrow exclamation marks read at a glance. The unlit ones are text ink faded to
// `faded` (§1: the words "Found by N sources" beside them carry the level, not the marks).
export const SEVERITY_MARK = { size: 24, stroke: 3.25, faded: 0.25 } as const;
// The lit marks' colour by level (Demir, #62): one lit mark yellow, two orange, all three
// red, each at least 3:1 on the panel (§1 non-text contrast: 3.4, 3.3 and the error red). The
// orange is a bright one, hue 30, kept apart from the rust-coral of the links (hue 15).
// The level is in words too ("Found by 2 sources"), so it never rests on the colour (§1).
export const SEVERITY_COLORS = {
  1: "#B58100",
  2: "#D9730D",
  3: "var(--mantine-color-negative-7)",
} as const;
// The arrows and Previous/Next buttons use a slightly larger icon.
export const NAV_ICON = { size: 18, stroke: 1.5 } as const;
// The kind and result icons in an AEN card's header and details.
export const CARD_ICON = { size: 18, stroke: 1.5 } as const;
// An icon beside an 18px panel heading ("AI analysis", a flag's heading): the heading's size,
// so it doesn't look shrunk next to it (unslop, #62).
export const HEADING_ICON = { size: 18, stroke: 1.5 } as const;
// The large icon that marks the dropzone in the import popup.
export const DROP_ICON = { size: 32, stroke: 1.5 } as const;
// The colours of a result (design-principles.md, run screen decisions): success or a solved
// run, and an error, a failed run or a key line. Text in an error colour uses ERROR_TEXT_COLOR
// instead, which has more contrast.
export const RESULT_COLOR = {
  success: "var(--mantine-color-positive-7)",
  error: "var(--mantine-color-negative-7)",
} as const;
// Error messages and their icons: negative.8 (the resolver's --mantine-color-error).
export const ERROR_TEXT_COLOR = "var(--mantine-color-error)";
// The light background of a result's badge (Mantine's light variant).
export const RESULT_TINT = {
  success: "var(--mantine-color-positive-light)",
  error: "var(--mantine-color-negative-light)",
} as const;
// The paler background of a whole line of code in a result's colour, such as a key line,
// so the code on it stays easy to read.
export const RESULT_WASH = {
  success: "var(--mantine-color-positive-0)",
  error: "var(--mantine-color-negative-0)",
} as const;
// A removed or added diff line, from the resolver, so it has its own dark values.
export const DIFF_COLOR = {
  removed: {
    wash: "var(--mosaic-diff-removed-wash)",
    sign: "var(--mosaic-diff-removed-sign)",
  },
  added: {
    wash: "var(--mosaic-diff-added-wash)",
    sign: "var(--mosaic-diff-added-sign)",
  },
} as const;
// The quiet 1 px line that separates regions (§2 Gestalt grouping).
export const HAIRLINE =
  "var(--mosaic-border-width) solid var(--mosaic-color-hairline)";
// The smallest target for a pointer or a finger, in px (§1 Targets, WCAG 2.2).
export const TARGET_SIZE = 24;
// The least target for a finger on the compact graph page (#47): Apple's 44 × 44 pt (§1 targets).
export const TOUCH_TARGET_SIZE = 44;
// A button a finger presses, at least TOUCH_TARGET_SIZE tall (§1 targets). Declared here, after
// TOUCH_TARGET_SIZE, because it reads that value.
export const TOUCH_BUTTON = { size: "md", mih: TOUCH_TARGET_SIZE } as const;
// Steps and Filter in the compact graph page's row (#56): 36 px tall with 14 px text, above
// the 24 px least target (§1 targets), so the row leaves the graph more of the screen. Fit
// and the Filter panel's controls, which a finger uses over or in the graph, stay at
// TOUCH_BUTTON.
export const ROW_BUTTON = { size: "sm" } as const;
// The room Mantine's focus ring takes outside a focused element, as CSS: its outline is 2 px
// wide and drawn 0.125rem (2 px) out (@mantine/core styles/global.css, .mantine-focus-auto;
// the .region ring in DatasetRuns.module.css matches it). Whatever may cover an element's
// edge, such as a sticky header, keeps this much more room, so the focus outline stays
// visible on all four sides (§1 keyboard).
export const FOCUS_RING_ROOM = "calc(2px + 0.125rem * var(--mantine-scale))";
// What a browser's own scroll to a focused control can fall short of its scroll padding:
// Chrome scrolls to whole pixels and puts the control up to 2 px higher than the padding
// asks (measured 0.7 to 1.5 px in the import popup's list). Added to the padding, so the
// focus ring above still clears a sticky header.
export const FOCUS_SCROLL_ROUNDING = "2px";
// A dataset run's row in the import popup before it is measured, in px: the task's name and
// its title, between the table cells' vertical spacing (TABLE_SPACING), on the 4 px grid.
// Rows that wrap or show an error are taller; the list measures each row it renders (§4 long
// lists).
export const DATASET_ROW_ESTIMATE = 72;
// The least content width of the import popup's columns, in px, so the columns don't shift
// as rows of either kind scroll into view (§4 CLS). The table gives the Task column all the
// width it can, so a width on a cell is ignored; a header cell's content holds the column
// open instead, and the cells' horizontal padding (TABLE_SPACING) adds 32. The last column:
// the Import button (68 px), and from sm "Imported" and "Open" (103 px). The Result column,
// from sm: the widest result, a SWE-chat session's "No score" (80 px; "Solved" is 67).
// Each on the 4 px grid.
export const IMPORT_COLUMN_WIDTH = { base: 68, sm: 104 } as const;
export const RESULT_COLUMN_WIDTH = 80;
// The run screen's AEN band, in px: its least height is the tallest closed centre card in
// the sample run (212 px, a rejected edit whose summary wraps at 360 px), on the 4 px
// grid. On a taller screen the band grows to fill it (#13).
export const BAND_HEIGHT = 212;
// An AEN card's border, in px: thin and neutral without a result, thicker in the result's
// colour (§1: the colour is paired with an icon and a word).
export const CARD_BORDER = { neutral: 1, result: 2 } as const;
// The label column of an AEN card's details, in px, so the values line up.
export const DETAIL_LABEL_WIDTH = 72;
// The timeline bar (#13), in px. A wave of thin bars mirrored around an axis: their heights
// are a Gaussian that peaks at the playhead (the centre AEN). Under it, a strip with one
// segment per AEN (each step in its result's colour, the task in the hairline's), and a
// notch under each error.
export const TIMELINE = {
  // The wave is the control you click or drag, far taller than TARGET_SIZE.
  waveHeight: 80,
  axisHeight: TARGET_SIZE, // the row of step numbers under the strip
  barPitch: 5, // from one bar to the next
  barWidth: 2,
  barMin: 4, // a bar far from the playhead
  sigma: 20, // the Gaussian's σ: how wide the peak is
  playheadWidth: 3,
  grip: 10, // the round grip on top of the playhead
  stripGap: 6, // between the wave and the strip
  stripHeight: 10,
  segmentGap: 2, // between two segments of the strip
  notch: 5, // the notch under an error segment: its height and half its width
  // A failure flag's later evidence steps, above the wave: a short stake, about as wide as
  // the flag's pole and shorter, lifted as far as the pole ends above the strip's baseline,
  // so ticks and poles stand on one line.
  evidenceTick: { width: 1, height: 8, lift: 2 },
  // A failure flag's marker: its pole is flagPole into its 24 px target (the pole is 5 of
  // the icon's 24 units in, so 3.3 px into the 16 px icon, which starts 4 px into the
  // target), and the flag's cloth ends flagCloth right of the pole (at 20 units).
  flagPole: 7,
  flagCloth: 10,
  // Each step gets at least this much room, so a step's own target is 24 px wide (§1
  // Targets). When a run doesn't fit, the timeline becomes a window that slides to keep
  // the playhead in the middle.
  stepMin: TARGET_SIZE,
  fade: 32, // the faded edge of the window, where more steps are hidden
  tickSpacing: 48, // the least room between two step numbers
  // About half the width of a step's name ("Step 140") in the row of numbers: closer to
  // an edge than this, the name lines up with the edge instead of centring.
  nameRoom: 32,
} as const;
// The run's step graph (#59), in px: the size of a step node and the links' corners and
// arrowheads. The boxes and their arrows take their sizes from CLUSTER_GRAPH.
export const GRAPH = {
  // Small enough that more of a run fits the graph page, still with a 16 px title over a
  // 14 px kind line. 140 px fits a three-digit step's title beside a 12 px "Unknown".
  nodeWidth: 140,
  nodeHeight: 52, // two lines: the title, then the kind
  cornerRadius: 6, // the corners of a link routed through the gaps
  arrow: 7, // the arrowhead's length
  edgeWidth: 1.5, // a line between two nodes, in the graph, its legend and the homepage's
  // The Kind and Result labels in the Filter panel share one width, as wide as "Result", the
  // longer label, so both rows of chips start on one line. In ch, so the width follows text
  // zoom (§1 resize text) (#47).
  chipLabelWidth: "6ch",
  // The least height of the graph on the compact page, in px: the graph otherwise fills the
  // screen under its row (#56), and a short screen or a phone held upright still leaves it
  // room for two closed boxes (CLUSTER_GRAPH.boxHeight) one above the other.
  compactMinHeight: 280,
  // How long the zoom readout stays after the last zoom change on the compact page, in ms
  // (#47). Under reduced motion it still waits this long, but drops out without a fade.
  zoomReadoutHide: 1500,
  // The centre AEN's card beside the graph, from sm: as wide as a card in the band of a
  // laptop screen, so the graph gets the rest.
  cardWidth: 360,
  // How far the user can zoom out (a long run at a glance) and in. 35 % (Demir, #64): a
  // laptop's graph shows about 8 boxes across, and they still read as boxes. A 52 px
  // step is then 18 px tall, under the 24 px target (§1 targets); WCAG 2.5.8 allows it
  // because ← → and the timeline reach every step too (graph decision 9).
  minZoom: 0.35,
  // The first view and the fit button fit the whole run, but no further out than this; a
  // longer run opens here with the centre AEN in view, and is panned or zoomed into.
  minFitZoom: 0.35,
  maxZoom: 1.5,
  // The most the fit zooms in on a short run; more would make the nodes look oversized.
  // The user can still zoom in to maxZoom.
  maxFillZoom: 1.25,
  // The graph pans to the centre AEN when it comes closer than this to a side of the view
  // (or is cut at the top or bottom), else it stays put, so a clicked node stays under
  // the pointer.
  viewMargin: 32,
  centreRing: 3, // the ring around the centre AEN, in text ink, thicker than any result border
  controlSize: 28, // a zoom button, on the 4 px grid and over TARGET_SIZE
  legendLine: { width: 28, height: 12 }, // a line's sample in the legend
  // A step or box the chips leave out (#51): dimmed, never hidden, so the left-to-right order
  // still shows time. Deliberately under 3:1; the centre's ring stays whole.
  dimmedOpacity: 0.25,
  // The map in the bottom right corner (#59): a small picture of the whole graph. Each box is
  // in its phase kind's colour, an open box is one solid block without its phases and steps,
  // and the task (in no box) is in hairline ink; a coral box marks the part in view. 200 by
  // 140 px covers little of the graph in a frame about 420 px tall.
  minimap: { width: 200, height: 140 },
  // The map shows only in a graph at least this wide: its 200 px, and the zoom buttons' box
  // at the bottom left (about 100 px), with room between so the map never reaches them.
  minimapFrom: 480,
  // The zoom buttons' layer in the graph's frame, in CSS as --graph-layer-panels: over React
  // Flow's layer, with the map and the status line.
  layers: { panels: 5 },
} as const;
// The cluster graph (#59), in px: a run's boxes of phases and steps, laid out left to right.
// Each value is used by clusterLayout.ts; the look is tuned later (#64).
export const CLUSTER_GRAPH = {
  // A closed cluster box: its width and height. Every box is this tall, so the layout stays
  // simple: 20 px more than before, for the first concern's sentence.
  boxWidth: 264,
  boxHeight: 148,
  // How long opening or closing a box takes, in ms: the picture glides to its new place over
  // this time, and at once under reduced motion (useMotion, §1 motion).
  openMs: 250,
  // The space inside a cluster box and inside a phase box, on every side.
  pad: 12,
  // An open cluster box keeps its closed content at its top, without the concern sentence, since
  // each phase shows its own in full. Its height fits that content (openHeaderHeight in
  // clusterLayout.ts), so a box with a one-line summary and no notes has no empty band, and the
  // first phase box never touches the "AI concern" badge (Demir, #62). Measured in the browser:
  header: {
    top: 51, // the heading and the files, down to the summary
    fontPx: 14, // the summary's size: Mantine's sm text size
    // A safe over-estimate of a 14 px character's average width, so a line is never missed.
    // Only used where the text can't be measured (textLines.ts), as in the tests.
    charPx: 7.6,
    linePx: 18.2, // one line of the summary, which shows at most two
    inset: 20, // the summary's width is the box's less its padding and borders
    notes: 29, // the returns, loops and "AI concern" row, with the gap above it
    gap: 12, // under the content, before the first phase box
  },
  // A phase box's heading line, above its steps.
  phaseHeader: 28,
  // A phase box's concern sentence, under its heading line, when it has one. It wraps to as
  // many lines as its box is wide, so its height comes from concernHeight (clusterLayout.ts)
  // with these values, in px.
  concern: {
    fontPx: 12, // Mantine's xs text size
    // A safe over-estimate of a 12 px character's average width, so a line never spills.
    // Only used where the text can't be measured (textLines.ts), as in the tests.
    charPx: 6.6,
    linePx: 15.6, // 12 px text at line-height 1.3 (LINE in ClusterNodes.tsx)
    pad: 8, // the line's padding on each side: Mantine's xs spacing (0.5rem)
    // The room under the text, for the centre's ring (5 px outside a step) and the step's
    // focus outline, so neither covers the words.
    clearance: 8,
  },
  // The gap between two phase boxes stacked in one cluster box.
  phaseGap: 12,
  // How many steps sit in one row of a phase box's grid.
  columns: 4,
  // The gap between two step nodes in that grid.
  stepGap: 12,
  // ELK's spacing: between boxes side by side (node), and between two layers of boxes (layer).
  spacing: { node: 48, layer: 72 },
  // An arrow's width, in px: it grows with the number of passes from min up to max. perRoot
  // is how fast it grows, and gap is the space between two arrows that share a route, like the
  // two tracks of a road.
  arrow: { min: 2, max: 10, perRoot: 2, gap: 4 },
  // An arrowhead: its length is the longer of least and length times the arrow's width; its
  // half width is the larger of least times 0.6 and halfWidth times the width.
  head: { length: 3, halfWidth: 2, least: 8 },
  // The view may pan over an area 1.5 times the graph, never less than the graph plus a frame
  // on every side, so the graph can leave the screen and come back (#59). Used by getPanExtent.
  panArea: 1.5,
} as const;
// The minimap's colour for each phase kind (#59): the only place colour shows a kind, since
// the map has no room for words; the graph's boxes show the kind's icon and word (§1). No
// green or red, which mean results; each at least 3:1 on the surface (§1 graphics contrast).
export const PHASE_KIND_INK: Record<PhaseKind, string> = {
  explore: "#1D4ED8",
  reproduce: "#7C3AED",
  change: "#B45309",
  verify: "#0F766E",
  wrap_up: "#475569",
  other: "#78716C",
  unclear: "#78716C",
};
// The run sidebar (#14): its width in px, wide enough for most run names in monospace, and
// its toggle in the navbar, far over TARGET_SIZE. Below the breakpoint (a phone) the open
// sidebar covers the page instead. On the compact graph page (#56) it covers the page at any
// width, so its breakpoint there is wider than any screen, in px.
export const SIDEBAR = {
  width: 280,
  toggle: 40,
  breakpoint: "sm",
  overlayBreakpoint: 99999,
} as const;
// A phone's short side is under this many px, so a phone held sideways gets the compact graph
// page (#47) and a tablet keeps the desktop page.
export const COMPACT_SHORT_SIDE = 500;
// The touch-screen media queries of the compact graph page (#47), shared with its tests.
export const TOUCH_QUERIES = {
  sideways: `(pointer: coarse) and (max-height: ${COMPACT_SHORT_SIDE - 1}px)`,
  portrait: "(pointer: coarse) and (orientation: portrait)",
} as const;
// Rows a long list renders beyond each edge of what is on screen (§4 long lists), so a fast
// scroll stays filled: the import popup's dataset runs and the comparison's rows.
export const LIST_OVERSCAN = 5;
// The comparison of two runs (#20), in px. Its rows are a long list, so only the rows on
// screen are rendered (§4 long lists): each is measured once it renders.
export const COMPARISON = {
  // A row before it is measured: a step card with its summary, two detail rows and its
  // "Full content" button (measured 225). The empty slots that stand for the steps before
  // the runs are chosen take this height too.
  rowEstimate: 224,
  // The empty rows under the dropdowns before both runs are chosen.
  placeholderRows: 3,
} as const;
// The full content popup's widest size from sm up, in px: one run's step at a reading
// width, and two compared runs' steps side by side (#20), each about as wide as one.
export const FULL_CONTENT_WIDTH = { single: 920, compared: 1600 } as const;
// The words over a comparison's first divergence, in its coral ink (theme.other.divergence).
export const DIVERGENCE_INK = "var(--mosaic-divergence-ink)";
// The output line the AI says to look at (#65): the same coral as a divergence, which marks
// where to look too. Ink 5.4:1 on its wash (§1 contrast).
export const LOOK_HERE = {
  ink: DIVERGENCE_INK,
  wash: "var(--mosaic-divergence-wash)",
} as const;
// The bar on the left of a marked output line: a key line's red one and the AI's coral "Look
// here" one (CodeLines.tsx).
export const LINE_MARK_BAR = "3px";
// The least height of the AI hint's content (#65): about four lines of small text and the
// "Go to line" button, a usual answer, so asking, failing and answering keep it about as tall.
export const HINT_MIN_HEIGHT = "7.5rem";
// The room the run screen's centre card keeps under content scrolled into view: its sticky
// actions row (RunView.module.css, [data-card-actions]).
export const CARD_ACTIONS_ROOM = "4rem";
// Two things side by side, such as the comparison's dropdowns or its two summary panels:
// one above the other on a phone (SimpleGrid's props).
export const SIDE_BY_SIDE = {
  cols: { base: 1, sm: 2 },
  spacing: "sm",
} as const;
// How long the pointer rests on an icon button before its tooltip shows its words, in ms,
// so the tooltip doesn't flash while the pointer passes by.
export const TOOLTIP_DELAY = 300;
