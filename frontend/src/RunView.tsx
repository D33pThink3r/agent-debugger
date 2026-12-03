import { useMemo, useRef, useState } from "react";
import { Box, Center, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { getAens, getAenTitle, isTask, type Aen } from "./aens";
import type { Run } from "./api";
import { getEditDiff } from "./editDiff";
import { AenCard } from "./AenCard";
import { FullContent } from "./FullContent";
import { RunOverview } from "./RunOverview";
import { PreviousNextButtons, StepArrow } from "./StepNav";
import { Timeline } from "./Timeline";
import { BAND_HEIGHT } from "./theme";
import classes from "./RunView.module.css";

interface RunViewProps {
  run: Run;
}

export function RunView({ run }: RunViewProps) {
  const [centre, setCentre] = useState(0);
  const [fullOpen, setFullOpen] = useState(false);
  // The AEN under the pointer on the timeline, named in the run overview before a click.
  const [hovered, setHovered] = useState<number | null>(null);
  // The centre card's "Full content" button. After Previous or Next in the popup, the
  // button that opened it is gone, so focus returns to the current one instead.
  const fullContentRef = useRef<HTMLButtonElement>(null);

  const aens = getAens(run);
  const previous: Aen | undefined = aens[centre - 1];
  const current: Aen = aens[centre];
  const next: Aen | undefined = aens[centre + 1];
  // The task is first in the list, so a step's place in run.steps is one lower.
  // Memoised, because it parses the outputs of every earlier step.
  const diff = useMemo(
    () => (isTask(current) ? null : getEditDiff(run.steps, centre - 1)),
    [current, run.steps, centre],
  );

  function goToPrevious() {
    setCentre(centre - 1);
  }

  function goToNext() {
    setCentre(centre + 1);
  }

  return (
    <Stack gap="sm" w="100%" flex={1}>
      {/* Cards and arrows sit in a band whose height depends only on the screen, so the
          arrows stay put while stepping through (§2 Nielsen: consistency with standards;
          controls don't move). The band fills the room the screen has, and the centre
          card fills the band. A centre card taller than that (an open badge or reason)
          grows downward. */}
      <Group
        wrap="nowrap"
        align="stretch"
        gap="xs"
        w="100%"
        className={classes.row}
        style={{ "--band-height": `${BAND_HEIGHT}px` }}
      >
        <Box visibleFrom="sm" className={classes.band} style={{ flex: 2 }}>
          {previous && (
            <UnstyledButton
              className={classes.outerStep}
              onClick={goToPrevious}
              aria-label={`Go to ${getAenTitle(previous)}`}
            >
              <AenCard aen={previous} faded />
            </UnstyledButton>
          )}
        </Box>

        <Center visibleFrom="sm">
          <StepArrow
            direction="previous"
            onClick={previous ? goToPrevious : null}
          />
        </Center>

        <Box className={classes.band} mod="fill" style={{ flex: 3 }}>
          <AenCard
            aen={current}
            faded={false}
            diff={diff}
            onOpenFull={() => setFullOpen(true)}
            fullContentRef={fullContentRef}
          />
        </Box>

        <Center visibleFrom="sm">
          <StepArrow direction="next" onClick={next ? goToNext : null} />
        </Center>

        <Box visibleFrom="sm" className={classes.band} style={{ flex: 2 }}>
          {next && (
            <UnstyledButton
              className={classes.outerStep}
              onClick={goToNext}
              aria-label={`Go to ${getAenTitle(next)}`}
            >
              <AenCard aen={next} faded />
            </UnstyledButton>
          )}
        </Box>
      </Group>

      {/* On a phone the buttons sit right under the card's fixed-height slot: near the
          content and in the same place on every step. */}
      <Box hiddenFrom="sm">
        <PreviousNextButtons
          onPrevious={previous ? goToPrevious : null}
          onNext={next ? goToNext : null}
        />
      </Box>

      {/* Under the AENs, and on a phone under Previous and Next, so neither moves (#13).
          With only the task there is nothing to move between. */}
      {aens.length > 1 && (
        <>
          <Timeline
            aens={aens}
            centre={centre}
            hovered={hovered}
            onChange={setCentre}
            onHover={setHovered}
          />
          {/* sm on top of the Stack's sm: the overview is a group of its own (§2 Gestalt). */}
          <Box mt="sm">
            <RunOverview aens={aens} centre={centre} hovered={hovered} />
          </Box>
        </>
      )}

      {run.steps.length === 0 && <Text>This run has no steps</Text>}

      {/* Previous and Next move the centre, so closing lands on the step being read. */}
      <FullContent
        aen={current}
        diff={diff}
        total={run.steps.length}
        opened={fullOpen}
        onClose={() => setFullOpen(false)}
        returnFocusRef={fullContentRef}
        onPrevious={previous ? goToPrevious : null}
        onNext={next ? goToNext : null}
      />
    </Stack>
  );
}
