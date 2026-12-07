import {
  Button,
  Tooltip,
  UnstyledButton,
  type TooltipProps,
} from "@mantine/core";
import {
  IconLayoutBottombarCollapse,
  IconLayoutBottombarExpand,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  type Icon,
} from "@tabler/icons-react";
import { useMotion } from "./hooks";
import { MUTED_ICON, NAV_ICON, SECONDARY_BUTTON, TOOLTIP_DELAY } from "./theme";
import classes from "./PanelToggle.module.css";

// withLabel: the words beside the icon, in the same button as the page's other buttons
// (Steps, Graph), where there is room for them. Otherwise a quiet icon button of `size`.
type PanelToggleProps = {
  open: boolean;
  onToggle: () => void;
  controls: string; // the panel's id
  label: { hide: string; show: string };
  icon: { hide: Icon; show: Icon };
} & (
  | { withLabel: true }
  | {
      withLabel?: false;
      size: number; // in px, over TARGET_SIZE
      tooltipPosition: TooltipProps["position"];
      noTooltip?: boolean;
    }
);

// The icons of a toggle, by where its panel sits: the run sidebar on the left, the card
// beside the graph on the right, and a panel under its heading or button (the flags, the
// graph's map). The same place gets the same icon (§2 consistency).
export const PANEL_ICONS = {
  left: {
    hide: IconLayoutSidebarLeftCollapse,
    show: IconLayoutSidebarLeftExpand,
  },
  right: {
    hide: IconLayoutSidebarRightCollapse,
    show: IconLayoutSidebarRightExpand,
  },
  below: { hide: IconLayoutBottombarCollapse, show: IconLayoutBottombarExpand },
} as const;

// What the panel a toggle folds gets: folded, it stays in the page, only unseen, so the
// toggle's aria-controls still names it. Mantine's display would outrank the hidden
// attribute alone, so display is set too.
export function foldedProps(open: boolean) {
  return { hidden: !open, display: open ? undefined : "none" } as const;
}

// Shows and hides a panel: the run sidebar, the card beside the graph, the flags and the
// graph's map. A button with aria-expanded, so Enter and Space work it. Its icon isn't
// universal, so its words show beside it, or, as a quiet icon button, are its accessible
// name and show in a tooltip on hover and focus.
export function PanelToggle(props: PanelToggleProps) {
  const { open, onToggle, controls, label, icon } = props;
  const motion = useMotion();
  const words = open ? label.hide : label.show;
  const Icon = open ? icon.hide : icon.show;

  if (props.withLabel) {
    return (
      <Button
        {...SECONDARY_BUTTON}
        leftSection={<Icon {...MUTED_ICON} aria-hidden />}
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={controls}
      >
        {/* Both words share one cell, the other one invisible, so the button keeps the
            longer one's width and doesn't move when clicked. Invisible text isn't part
            of the accessible name. */}
        <span className={classes.words}>
          <span data-shown={open || undefined}>{label.hide}</span>
          <span data-shown={!open || undefined}>{label.show}</span>
        </span>
      </Button>
    );
  }

  return (
    <Tooltip
      label={words}
      position={props.tooltipPosition}
      transitionProps={motion}
      openDelay={TOOLTIP_DELAY}
      disabled={props.noTooltip}
    >
      <UnstyledButton
        className={classes.toggle}
        onClick={onToggle}
        aria-label={words}
        aria-expanded={open}
        aria-controls={controls}
        w={props.size}
        h={props.size}
      >
        <Icon {...NAV_ICON} aria-hidden />
      </UnstyledButton>
    </Tooltip>
  );
}
