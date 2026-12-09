import { Text } from "@mantine/core";
import { IconFlag } from "@tabler/icons-react";
import { AI_CONCERN } from "./text";
import { WEIGHT } from "./theme";
import classes from "./AiConcern.module.css";

// The mark of an AI concern (GLOSSARY: Concern): a flag, as the failure flags have (#60 makes
// every concern a flag), and the words "AI concern", in the concern ink on its wash. Colour,
// icon and words together, so colour is never the only cue (§1), and not red: a concern says
// the phase may be where the run went wrong, not that it failed (§2 consistency).
export function AiConcernBadge() {
  return (
    <span className={classes.badge}>
      <IconFlag size={12} stroke={1.5} aria-hidden />
      <Text span size="xs" fw={WEIGHT.medium} lh="18px">
        {AI_CONCERN}
      </Text>
    </span>
  );
}
