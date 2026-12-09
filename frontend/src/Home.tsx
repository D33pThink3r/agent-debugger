import { useId, type ReactNode } from "react";
import { Button, Container, Group, Stack, Text, Title } from "@mantine/core";
import { IconArrowRight } from "@tabler/icons-react";
import { Link } from "react-router";
import { HeroWave } from "./HeroWave";
import {
  CardBandDrawing,
  ComparisonDrawing,
  FailingStepDrawing,
  GraphDrawing,
  WhereToLookDrawing,
} from "./HomeDrawings";
import { useLoginState } from "./loginStore";
import { ROUTES } from "./routes";
import { LOG_IN, RUN_LIBRARY } from "./text";
import { NAV_ICON, READING_WIDTH, WEIGHT } from "./theme";
import classes from "./Home.module.css";

// The homepage (#44): what the tool is for. It lists no runs and has no import; one button
// leads to the run library, and a second to the login page while logged out (#36).
// Keep it in step with the app (#49): a ticket that changes a feature users can see updates
// this page on its own branch. The rule and the homepage's files: "Homepage" in CLAUDE.md,
// and "Commit, then review" in docs/TEAM-SETUP.md.
export default function Home() {
  const featuresTitleId = useId();
  const loginState = useLoginState();
  return (
    <Container size="lg" w="100%" px={0} py={{ base: "md", sm: "xl" }}>
      <Stack gap="xl">
        {/* The hero: the words on one side, the picture on the other, from md; stacked
            on a phone with the words first (§2: people scan top-left first). */}
        <div className={classes.hero}>
          <Stack gap="lg" align="flex-start">
            {/* At this size the hierarchy comes from the size, so a lighter weight than
                the other pages' headings keeps it from shouting. */}
            <Title order={1} fw={WEIGHT.strong} className={classes.headline}>
              Replay an agent's run, find the step that broke
            </Title>
            <Text size="lg" c="dimmed" maw={READING_WIDTH}>
              The Agent Run Debugger imports a coding agent's run and replays it
              step by step, so you can see which step failed and what it built
              on.
            </Text>
            {/* A real link (§1 semantics) with Mantine's focus ring, 50 px tall (lg), above
                the 24 px target (§1 targets). The arrow has the words next to it (§2
                icons). */}
            {/* Logged out, "Log in" sits next to it as the quieter second action (§2 visual
                hierarchy); it leads to the run library afterwards, where runs are imported.
                It is the row's last item, so appearing moves nothing (§4 CLS). On a phone it
                would wrap to a row of its own and push the picture down, so there only the
                navbar's "Log in" is shown. */}
            <Group gap="sm">
              <Button
                component={Link}
                to={ROUTES.runs}
                size="lg"
                rightSection={<IconArrowRight {...NAV_ICON} aria-hidden />}
              >
                Open the {RUN_LIBRARY}
              </Button>
              {loginState === "logged-out" && (
                <Button
                  component={Link}
                  to={ROUTES.login}
                  size="lg"
                  variant="default"
                  visibleFrom="xs"
                >
                  {LOG_IN}
                </Button>
              )}
            </Group>
          </Stack>
          <HeroWave />
        </div>

        {/* The five features in one hairline frame, so they read as one group (§2
            Gestalt: enclosed). The first is wide, the other four share two rows in pairs. */}
        <section aria-labelledby={featuresTitleId} className={classes.features}>
          <Stack gap="xxs" className={classes.featuresTitle}>
            <Title order={2} id={featuresTitleId}>
              What a run looks like
            </Title>
            <Text size="sm" c="dimmed">
              Drawn from the same sample run as the timeline above
            </Text>
          </Stack>
          <Feature
            title="Step through the timeline"
            drawing={<CardBandDrawing />}
            wide
          >
            Move from the task to the last step with the arrows, the keyboard or
            the timeline's playhead, whose strip shows every step's result. Each
            step says what the agent did and how it ended. Under the timeline,
            the files the agent opened follow the step, each marked recorded,
            reconstructed or unknown.
          </Feature>
          <Feature title="See a run as its phases" drawing={<GraphDrawing />}>
            The boxes show what the agent was doing, and the arrows show where
            it came back and where it went in circles.
          </Feature>
          <Feature
            title="Find the failing step"
            drawing={<FailingStepDrawing />}
            pairSecond
          >
            An error has an icon and the word Error, and the line in its output
            that says why is marked. Flags point out patterns across steps, such
            as an edit the editor keeps rejecting or a later edit that puts back
            the lines an earlier one replaced, and the AI flags the phases that
            look wrong. For a run with a reference fix, an AI analysis names the
            phase where the run went off track. Findings about the same steps
            are one flag, marked by how many sources found it.
          </Feature>
          <Feature
            title="Compare a solved and a failed run"
            drawing={<ComparisonDrawing />}
          >
            Put two runs of one task side by side, step by step or phase by
            phase. Their phases line up by kind and by the files they work on,
            and the first row where they part is marked. Choose a phase to open
            that run's steps there.
          </Feature>
          <Feature
            title="Ask where to look"
            drawing={<WhereToLookDrawing />}
            pairSecond
          >
            A short output shows on its step. For a long one, the AI says in two
            sentences why the agent ran the command and which line to read, and
            Full content marks that line.
          </Feature>
        </section>
      </Stack>
    </Container>
  );
}

// One feature: its heading and sentence, then its drawing, which is decorative.
function Feature({
  title,
  drawing,
  wide,
  pairSecond,
  children,
}: {
  title: string;
  drawing: ReactNode;
  wide?: boolean;
  pairSecond?: boolean; // the right one of two that share a row: the hairline between them
  children: ReactNode;
}) {
  return (
    <div
      className={classes.feature}
      data-wide={wide || undefined}
      data-pair-second={pairSecond || undefined}
    >
      <Stack gap="xs">
        <Title order={3}>{title}</Title>
        <Text c="dimmed" maw={READING_WIDTH}>
          {children}
        </Text>
      </Stack>
      <div className={classes.drawing} aria-hidden>
        {drawing}
      </div>
    </div>
  );
}
