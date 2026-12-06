import { Button, Stack, Text, Title } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { Link } from "react-router";
import { ROUTES } from "./routes";
import { RUN_LIBRARY } from "./text";
import { NAV_ICON, READING_WIDTH, TIMELINE, WEIGHT } from "./theme";
import { GRIP_RADIUS, Playhead, WaveBars } from "./WaveMarks";
import classes from "./NotFound.module.css";

// The lost trail over the "404": the timeline's wave (#13), broken where the playhead
// stands, so the page speaks the app's own language instead of a stock illustration.
// The gap (8 bars, 40 px) is narrower than the Gaussian's peak, so the wave rises before
// it breaks off. It sits in the middle of the trail, so the playhead stands in the 0.
const TRAIL = {
  bars: 64, // the whole trail, gap included
  gap: { start: 28, end: 36 }, // the missing bars, from start up to but not including end
} as const;
// Midway between the last bar before the gap and the first bar after it.
const PLAYHEAD =
  ((TRAIL.gap.start - 1 + TRAIL.gap.end) * TIMELINE.barPitch +
    TIMELINE.barWidth) /
  2;
const TRAIL_WIDTH = TRAIL.bars * TIMELINE.barPitch;
const AXIS_Y = TIMELINE.waveHeight / 2;

// Decorative only (aria-hidden): the words below say everything it shows. It doesn't move,
// so it needs nothing for reduced motion (§1 motion).
function LostTrail() {
  return (
    <svg
      className={classes.trail}
      // The grip reaches half its size above the wave.
      viewBox={`0 ${-GRIP_RADIUS} ${TRAIL_WIDTH} ${TIMELINE.waveHeight + GRIP_RADIUS}`}
      width={TRAIL_WIDTH}
      aria-hidden
      focusable="false"
    >
      {/* The axis stops at the gap: the run's trail is lost there. */}
      <WaveBars
        count={TRAIL.bars}
        playhead={PLAYHEAD}
        axisY={AXIS_Y}
        gap={TRAIL.gap}
      />
      {/* The playhead, standing where no step is. */}
      <Playhead x={PLAYHEAD} top={0} />
    </svg>
  );
}

// An address that isn't a page, or a run that doesn't exist (#37). It shows inside the
// AppShell, so the navbar stays and the reader can go anywhere from here.
export function NotFound() {
  return (
    <Stack
      flex={1}
      justify="center"
      align="center"
      gap="lg"
      py="xl"
      ta="center"
    >
      {/* A large "404" in silhouette with the lost trail over its middle, so the playhead
          stands in the 0. Both are decorative (aria-hidden): "Page not found" in the
          heading says the same in words. */}
      <div className={classes.stage}>
        <span
          className={classes.silhouette}
          style={{ fontWeight: WEIGHT.strong }}
          aria-hidden
        >
          404
        </span>
        <LostTrail />
      </div>
      {/* One heading names the page (§1 semantics): "Page not found" says what happened,
          so it is in the h1 too, for someone moving by headings. The slogan is the most
          prominent line; the plain words sit above it, small and dimmed (§2 visual
          hierarchy). */}
      <Title order={1}>
        <Text
          component="span"
          display="block"
          c="dimmed"
          ff="monospace"
          fz="md"
          fw={WEIGHT.regular}
          mb="xs"
        >
          Page not found
        </Text>
        Lost in prompts
      </Title>
      <Text c="dimmed" maw={READING_WIDTH}>
        This address isn't a page in the app, or the run it points to doesn't
        exist. The {RUN_LIBRARY} lists every run that has been imported.
      </Text>
      <BackToLibraryButton />
    </Stack>
  );
}

// The way back from a page that can't show what its address asks for: here, and a
// comparison of runs of different tasks (#20). A real link (§1 semantics), reached with Tab,
// with Mantine's focus ring. Mantine's button is 36 px tall, above TARGET_SIZE (§1 targets).
// Its icon has the words next to it (§2 icons).
export function BackToLibraryButton() {
  return (
    <Button
      component={Link}
      to={ROUTES.runs}
      leftSection={<IconArrowLeft {...NAV_ICON} aria-hidden />}
    >
      Back to the {RUN_LIBRARY}
    </Button>
  );
}
