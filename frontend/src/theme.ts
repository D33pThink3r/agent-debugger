import {
  createTheme,
  type MantineColorsTuple,
  type CSSVariablesResolver,
} from "@mantine/core";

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
    canvas: "#faf9f5",
    surface: "#ffffff",
    hairline: "rgba(20, 20, 19, 0.12)",
    hoverTint: "rgba(20, 20, 19, 0.04)",
    muted: "#5f5d58",
    // The app's one easing curve, also in CSS as --mosaic-easing.
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    headerHeight: 64,
    footerHeight: 64,
  },
});

export const resolver: CSSVariablesResolver = (theme) => ({
  variables: { "--mosaic-easing": theme.other.easing },
  light: {
    "--mantine-color-body": theme.other.canvas,
    "--mantine-color-dimmed": theme.other.muted,
    "--mantine-color-error": "var(--mantine-color-negative-8)",
    "--mosaic-color-hover": theme.other.hoverTint,
    "--mosaic-color-hairline": theme.other.hairline,
  },
  dark: {},
});

// Shared style values that are not Mantine props.
// Long lines wrap anywhere, so a path or URL never forces a sideways scroll.
export const WRAP = {
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
} as const;
// Long prose stops here (#12: readable line length). About 80 characters, because 1ch is
// wider than an average letter.
export const READING_WIDTH = "64ch";
// Code meant for reading at length (the popup): 13/20 instead of Mantine's 12px.
// The line height is also the row height of the popup's section headers.
export const CODE_TEXT = { size: 13, lineHeight: "20px" } as const;
// One icon size and stroke for small icons next to text.
export const ICON = { size: 16, stroke: 1.5 } as const;
// The arrows and Previous/Next buttons use a slightly larger icon.
export const NAV_ICON = { size: 18, stroke: 1.5 } as const;
// The kind and result icons in an AEN card's header and details.
export const CARD_ICON = { size: 18, stroke: 1.5 } as const;
// The quiet 1 px line that separates regions (§2 Gestalt grouping).
export const HAIRLINE = "1px solid var(--mosaic-color-hairline)";
