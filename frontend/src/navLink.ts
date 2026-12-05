import classes from "./App.module.css";

// What every navbar link and the "Log out" button share, so they look alike (§2 Nielsen:
// consistency) and are equally tall (§1 targets).
export const NAV_LINK_PROPS = {
  c: "inherit",
  underline: "hover",
  py: "xs",
  className: classes.navLink,
} as const;
