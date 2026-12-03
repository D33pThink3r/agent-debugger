import {
  createTheme,
  Table,
  Tabs,
  type MantineColorsTuple,
  type CSSVariablesResolver,
} from "@mantine/core";
import type { CSSProperties } from "react";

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

export const theme = createTheme({
  primaryColor: "coral",
  primaryShade: 8,
  black: "#141413",
  colors: { coral, positive, negative },
  spacing: {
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
    // The dropzone's dashed border at rest, in CSS as --mosaic-color-drop-border. Darker
    // than the hairline, because a dashed line shows only half its ink and the zone must
    // read as a place to drop (§2 Gestalt grouping).
    dropBorder: "rgba(20, 20, 19, 0.28)",
    muted: "#5f5d58",
    // The app's one easing curve, also in CSS as --mosaic-easing.
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    // How long something that moves takes, in ms: the popups and the filter's indicator
    // read it here (useMotion in hooks.ts). 0 when the user asks for reduced motion.
    motionDuration: 200,
    // Hover colour changes are quicker, in CSS as --mosaic-hover-duration.
    hoverDuration: "150ms",
    // The width of the app's own borders (the hairline, the dropzone), in CSS as
    // --mosaic-border-width.
    borderWidth: "1px",
    // The gap between a navbar link and its underline, in CSS as --mosaic-underline-offset,
    // and the open page's thicker underline, in CSS as --mosaic-underline-thickness.
    underlineOffset: "6px",
    underlineThickness: "2px",
    headerHeight: 64,
    footerHeight: 64,
  },
  components: {
    // The defaults of every table, not only the tables of runs: a new table gets them too.
    // Today the only tables are the run library and the import popup's dataset runs, which
    // look alike this way. Headers are quieter than the values below them, so the two rows read apart, and sit on
    // the page's canvas colour (§2 visual hierarchy).
    Table: Table.extend({
      defaultProps: {
        verticalSpacing: "sm",
        horizontalSpacing: "md",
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
  },
});

export const resolver: CSSVariablesResolver = (theme) => ({
  variables: {
    "--mosaic-easing": theme.other.easing,
    "--mosaic-hover-duration": theme.other.hoverDuration,
    "--mosaic-border-width": theme.other.borderWidth,
    "--mosaic-underline-offset": theme.other.underlineOffset,
    "--mosaic-underline-thickness": theme.other.underlineThickness,
  },
  light: {
    "--mantine-color-body": theme.other.canvas,
    "--mantine-color-dimmed": theme.other.muted,
    "--mantine-color-error": "var(--mantine-color-negative-8)",
    "--mosaic-color-hover": theme.other.hoverTint,
    "--mosaic-color-hairline": theme.other.hairline,
    "--mosaic-color-surface": theme.other.surface,
    "--mosaic-color-drop-border": theme.other.dropBorder,
  },
  dark: {},
});

// Shared style values that are not Mantine props.
// Long lines wrap anywhere, so a path or URL never forces a sideways scroll.
export const WRAP = {
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
} as const;
// Short values that stay on one line, such as a result or a date in a table.
export const NOWRAP = { whiteSpace: "nowrap" } as const;
// Digits of equal width, so numbers and times line up and don't shift as they change.
export const TABULAR = { fontVariantNumeric: "tabular-nums" } as const;
// Long prose stops here (#12: readable line length). About 80 characters, because 1ch is
// wider than an average letter.
export const READING_WIDTH = "64ch";
// The widest a page's content gets, so a table row's values stay close together on wide
// screens.
export const PAGE_WIDTH = "75rem";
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
// The arrows and Previous/Next buttons use a slightly larger icon.
export const NAV_ICON = { size: 18, stroke: 1.5 } as const;
// The kind and result icons in an AEN card's header and details.
export const CARD_ICON = { size: 18, stroke: 1.5 } as const;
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
// The quiet 1 px line that separates regions (§2 Gestalt grouping).
export const HAIRLINE =
  "var(--mosaic-border-width) solid var(--mosaic-color-hairline)";
