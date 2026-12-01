import { useRef, useState } from "react";
import { Box, Center, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { getAens, getAenTitle, type Aen } from "./aens";
import type { Run } from "./api";
import { AenCard } from "./AenCard";
import { FullContent } from "./FullContent";
import { PhoneNav, StepArrow } from "./StepNav";
import classes from "./RunView.module.css";

// The tallest closed centre card in the sample run (205 px, a step with a badge),
// rounded up to the 4 px grid.
const BAND_HEIGHT = 208;

interface RunViewProps {
  run: Run;
}

export function RunView({ run }: RunViewProps) {
  const [centre, setCentre] = useState(0);
  const [fullOpen, setFullOpen] = useState(false);
  // The centre card's "Full content" button. After Previous or Next in the popup, the
  // button that opened it is gone, so focus returns to the current one instead.
  const fullContentRef = useRef<HTMLButtonElement>(null);

  const aens = getAens(run);
  const previous: Aen | undefined = aens[centre - 1];
  const current: Aen = aens[centre];
  const next: Aen | undefined = aens[centre + 1];

  function goToPrevious() {
    setCentre(centre - 1);
  }

  function goToNext() {
    setCentre(centre + 1);
  }

  return (
    <Stack gap="sm" w="100%">
      {/* Cards and arrows are centred in a band of fixed height, so the arrows stay put
          while stepping through (§2 Nielsen: consistency with standards; controls don't move). A centre card taller
          than the band (an open badge or reason) grows downward. */}
      <Group
        wrap="nowrap"
        align="flex-start"
        gap="xs"
        w="100%"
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

        <Center visibleFrom="sm" h={BAND_HEIGHT}>
          <StepArrow
            direction="previous"
            onClick={previous ? goToPrevious : null}
          />
        </Center>

        <Box className={classes.band} style={{ flex: 3 }}>
          <AenCard
            aen={current}
            faded={false}
            onOpenFull={() => setFullOpen(true)}
            fullContentRef={fullContentRef}
          />
        </Box>

        <Center visibleFrom="sm" h={BAND_HEIGHT}>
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
        <PhoneNav
          onPrevious={previous ? goToPrevious : null}
          onNext={next ? goToNext : null}
        />
      </Box>

      {run.steps.length === 0 && <Text>This run has no steps</Text>}

      {/* Previous and Next move the centre, so closing lands on the step being read. */}
      <FullContent
        aen={current}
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
