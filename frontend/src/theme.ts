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
    headerHeight: 64,
    footerHeight: 64,
  },
});

export const resolver: CSSVariablesResolver = (theme) => ({
  variables: {},
  light: {
    "--mantine-color-body": theme.other.canvas,
    "--mantine-color-dimmed": theme.other.muted,
    "--mantine-color-error": "var(--mantine-color-negative-8)",
    "--mosaic-color-hover": theme.other.hoverTint,
  },
  dark: {},
});
