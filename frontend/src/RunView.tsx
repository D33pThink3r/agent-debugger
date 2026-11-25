import { useState } from "react";
import {
  ActionIcon,
  Box,
  Button,
  Group,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconArrowLeft, IconArrowRight } from "@tabler/icons-react";
import type { Step } from "./api";
import { AenCard } from "./AenCard";
import classes from "./RunView.module.css";

interface RunViewProps {
  steps: Step[];
}

export function RunView({ steps }: RunViewProps) {
  const [centre, setCentre] = useState(0);

  if (steps.length === 0) {
    return <Text>This run has no steps</Text>;
  }

  const previous: Step | undefined = steps[centre - 1];
  const current: Step = steps[centre];
  const next: Step | undefined = steps[centre + 1];

  function goToPrevious() {
    setCentre(centre - 1);
  }

  function goToNext() {
    setCentre(centre + 1);
  }

  return (
    <Stack gap="sm" w="100%">
      <Group wrap="nowrap" align="center" gap="xs" w="100%">
        <Box visibleFrom="sm" style={{ flex: 2, minWidth: 0 }}>
          {previous && (
            <UnstyledButton
              className={classes.outerStep}
              onClick={goToPrevious}
              aria-label={`Go to step ${previous.position + 1}`}
            >
              <AenCard step={previous} faded />
            </UnstyledButton>
          )}
        </Box>

        <ActionIcon
          visibleFrom="sm"
          variant="subtle"
          color="dark"
          size="lg"
          className={classes.arrow}
          aria-label="Previous step"
          disabled={!previous}
          onClick={goToPrevious}
        >
          <IconArrowLeft size={18} stroke={1.5} aria-hidden />
        </ActionIcon>

        <Box style={{ flex: 3, minWidth: 0 }}>
          <AenCard step={current} faded={false} />
        </Box>

        <ActionIcon
          visibleFrom="sm"
          variant="subtle"
          color="dark"
          size="lg"
          className={classes.arrow}
          aria-label="Next step"
          disabled={!next}
          onClick={goToNext}
        >
          <IconArrowRight size={18} stroke={1.5} aria-hidden />
        </ActionIcon>

        <Box visibleFrom="sm" style={{ flex: 2, minWidth: 0 }}>
          {next && (
            <UnstyledButton
              className={classes.outerStep}
              onClick={goToNext}
              aria-label={`Go to step ${next.position + 1}`}
            >
              <AenCard step={next} faded />
            </UnstyledButton>
          )}
        </Box>
      </Group>

      <Group hiddenFrom="sm" grow>
        <Button
          variant="default"
          size="md"
          leftSection={<IconArrowLeft size={18} stroke={1.5} aria-hidden />}
          disabled={!previous}
          onClick={goToPrevious}
        >
          Previous
        </Button>
        <Button
          variant="default"
          size="md"
          rightSection={<IconArrowRight size={18} stroke={1.5} aria-hidden />}
          disabled={!next}
          onClick={goToNext}
        >
          Next
        </Button>
      </Group>
    </Stack>
  );
}
