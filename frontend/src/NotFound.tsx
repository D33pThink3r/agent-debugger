import { Button, Stack, Text, Title } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { Link } from "react-router";
import { ROUTES } from "./routes";
import { NAV_ICON, READING_WIDTH, TIMELINE, WEIGHT } from "./theme";
import { waveBarHeight } from "./wave";
import classes from "./NotFound.module.css";

// The lost trail over the "404": the timeline's wave (#13), broken where the playhead
// stands, so the page speaks the app's own language instead of a stock illustration.
// The gap (8 bars, 40 px) is narrower than the Gaussian's peak, so the wave rises before
// it breaks off. It sits in the middle of the trail, so the playhead stands in the 0.
const TRAIL = {
  bars: 64, // the whole trail, gap included
  gapStart: 28, // the first missing bar
  gapEnd: 36, // the first bar after the gap
} as const;
// Midway between the last bar before the gap and the first bar after it.
const PLAYHEAD =
  ((TRAIL.gapStart - 1 + TRAIL.gapEnd) * TIMELINE.barPitch +
    TIMELINE.barWidth) /
  2;
const TRAIL_WIDTH = TRAIL.bars * TIMELINE.barPitch;
const GRIP_RADIUS = TIMELINE.grip / 2;
const AXIS_Y = TIMELINE.waveHeight / 2;

// Decorative only (aria-hidden): the words below say everything it shows. It doesn't move,
// so it needs nothing for reduced motion (§1 motion).
function LostTrail() {
  const bars = [];
  for (let i = 0; i < TRAIL.bars; i++) {
    if (i >= TRAIL.gapStart && i < TRAIL.gapEnd) continue;
    const x = i * TIMELINE.barPitch;
    const height = waveBarHeight(x - PLAYHEAD);
    bars.push(
      <rect
        key={i}
        className={classes.bar}
        data-played={i < TRAIL.gapStart || undefined}
        x={x}
        y={AXIS_Y - height / 2}
        width={TIMELINE.barWidth}
        height={height}
        rx={TIMELINE.barWidth / 2}
      />,
    );
  }
  const gapLeft = TRAIL.gapStart * TIMELINE.barPitch;
  const gapRight = TRAIL.gapEnd * TIMELINE.barPitch;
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
      <line
        className={classes.axis}
        x1={0}
        x2={gapLeft}
        y1={AXIS_Y}
        y2={AXIS_Y}
      />
      <line
        className={classes.axis}
        x1={gapRight}
        x2={TRAIL_WIDTH}
        y1={AXIS_Y}
        y2={AXIS_Y}
      />
      {bars}
      {/* The playhead, standing where no step is. */}
      <line
        className={classes.playhead}
        x1={PLAYHEAD}
        x2={PLAYHEAD}
        y1={0}
        y2={TIMELINE.waveHeight}
        strokeWidth={TIMELINE.playheadWidth}
      />
      <circle className={classes.grip} cx={PLAYHEAD} cy={0} r={GRIP_RADIUS} />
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
        <span className={classes.silhouette} aria-hidden>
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
        Lost in prompts.
      </Title>
      <Text c="dimmed" maw={READING_WIDTH}>
        This address isn't a page in the app, or the run it points to doesn't
        exist. The run library lists every run that has been imported.
      </Text>
      {/* A real link (§1 semantics), reached with Tab, with Mantine's focus ring. Mantine's
          button is 36 px tall, above TARGET_SIZE (§1 targets). Its icon has the words
          next to it (§2 icons). */}
      <Button
        component={Link}
        to={ROUTES.runs}
        leftSection={<IconArrowLeft {...NAV_ICON} aria-hidden />}
      >
        Back to the run library
      </Button>
    </Stack>
  );
}
