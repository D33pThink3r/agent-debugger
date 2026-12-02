// Hooks that more than one component shares.
import { useMantineTheme } from "@mantine/core";
import { useMediaQuery, useReducedMotion } from "@mantine/hooks";

// The motion duration (in ms) and easing curve for things that move (theme.ts): the popups
// and the run library's filter. No motion when the user asks for it (§1 motion).
export function useMotion() {
  const theme = useMantineTheme();
  const reduceMotion = useReducedMotion();
  return {
    duration: reduceMotion ? 0 : theme.other.motionDuration,
    timingFunction: theme.other.easing,
  };
}

// Below Mantine's sm breakpoint, where a popup fills the screen.
export function useIsPhone() {
  const theme = useMantineTheme();
  return useMediaQuery(`(max-width: ${theme.breakpoints.sm})`);
}
