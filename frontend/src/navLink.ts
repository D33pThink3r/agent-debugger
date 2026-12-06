import classes from "./App.module.css";

// Shared by every navbar link and the "Log out" button, so they look alike and are
// equally tall.
export const NAV_LINK_PROPS = {
  c: "inherit",
  underline: "hover",
  py: "xs",
  className: classes.navLink,
} as const;
