import { useRef, type CSSProperties, type RefObject } from "react";
import { Box, Group, Text } from "@mantine/core";
import type { Run, Step, StepPair } from "./api";
import {
  describePair,
  isDifference,
  RUN_SIDES,
  type RunSide,
} from "./comparison";
import { DivergeHere, MissingItem } from "./ComparisonParts";
import { getEditDiff } from "./editDiff";
import {
  FullContentPopup,
  getFullContentSections,
  getFullContentTitle,
  SECTION_SLOTS,
  type SectionSlot,
  useOpenOnKeyLine,
} from "./FullContent";
import { RunMark } from "./RunTableParts";
import { DIVERGE_HERE } from "./text";
import { FULL_CONTENT_WIDTH, WEIGHT } from "./theme";
import classes from "./ComparedFullContent.module.css";

type Sections = ReturnType<typeof getFullContentSections>;

// One compared run's side: its name and step (or that it has none in this row), then its
// sections in `slots`, an empty cell where it has none, so each lines up with the other
// run's (§2 Gestalt alignment).
function ComparedSide({
  run,
  step,
  side,
  sections,
  slots,
}: {
  run: Run;
  step: Step | null;
  side: RunSide;
  sections: Sections | null; // null without a step
  slots: SectionSlot[];
}) {
  return (
    <div className={classes.side}>
      <Group gap="xs">
        <RunMark side={side} />
        {step ? (
          <Text fw={WEIGHT.medium}>
            {getFullContentTitle(step, run.steps.length)}
          </Text>
        ) : (
          <MissingItem side={side} />
        )}
      </Group>
      {slots.map((slot) => (
        <div key={slot}>{sections?.[slot]}</div>
      ))}
    </div>
  );
}

// Two compared runs' full content in one popup (#20): one row of the comparison, Run A's
// step on the left and Run B's on the right, with a line between them (one above the other
// on a phone). Their sections share rows, so Reason sits beside Reason and output beside
// output, and they scroll together. Previous and Next move both runs one row at a time,
// through the rows the comparison shows, both ways on every row. On a row where the runs
// differ, a notice under the title says so.
export function ComparedFullContent({
  runs,
  pair,
  steps,
  ...popup
}: {
  runs: Run[];
  pair: StepPair;
  steps: (Step | null)[]; // each side's step in the pair, by RunSide
  opened: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
  onPrevious: (() => void) | null; // null on the first row
  onNext: (() => void) | null; // null on the last row
  onClosed: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useOpenOnKeyLine(scrollRef, steps[0] ?? steps[1], popup.opened);
  const title = describePair(pair);
  const diverges = isDifference(pair);
  // Each step's sections, with an edit's diff as the run page's popup shows it, worked out
  // from the run's earlier steps.
  const sections = RUN_SIDES.map((side) => {
    const step = steps[side];
    const { steps: runSteps } = runs[side];
    return (
      step &&
      getFullContentSections(
        step,
        getEditDiff(runSteps, runSteps.indexOf(step)),
      )
    );
  });
  // The slots either run has a section in; a slot neither has takes no row.
  const slots = SECTION_SLOTS.filter((slot) =>
    sections.some((section) => section?.[slot]),
  );
  return (
    <FullContentPopup
      title={title}
      announcement={diverges ? `${title}. ${DIVERGE_HERE}` : title}
      width={FULL_CONTENT_WIDTH.compared}
      notice={diverges && <DivergeHere />}
      {...popup}
    >
      <Box ref={scrollRef} className={classes.scroll}>
        <div
          className={classes.sides}
          // The name row, then one row per slot.
          style={{ "--rows": slots.length + 1 } as CSSProperties}
        >
          {RUN_SIDES.map((side) => (
            <ComparedSide
              key={side}
              run={runs[side]}
              step={steps[side]}
              side={side}
              sections={sections[side]}
              slots={slots}
            />
          ))}
        </div>
      </Box>
    </FullContentPopup>
  );
}
