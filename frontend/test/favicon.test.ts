import { expect, it } from "vitest";
import favicon from "../public/favicon.svg?raw";
import { theme } from "../src/theme";

// The tab icon is a file in public/, so it can't read the theme and copies its colours.
// Each must still match its token, or the icon has drifted from the app.
const COPIED_TOKENS = {
  surface: theme.other?.surface,
  muted: theme.other?.muted,
  unknownInk: theme.other?.unknownInk,
  "coral.8": theme.colors?.coral?.[8],
  "positive.7": theme.colors?.positive?.[7],
  "negative.7": theme.colors?.negative?.[7],
};

it.each(Object.entries(COPIED_TOKENS))(
  "the tab icon uses the theme's %s",
  (token, colour) => {
    expect(
      favicon,
      `public/favicon.svg no longer uses ${token}: update its fills and comment`,
    ).toContain(`fill="${colour}"`);
  },
);
