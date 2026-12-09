// The icon of each phase kind, for the cluster graph's boxes (#59) and the phase comparison
// (#63). Each has its label (PHASE_KIND_LABELS) beside it (§2 icons). Kept apart from the
// graph, so the comparison doesn't load the graph's code (§4 code splitting).
import {
  IconBug,
  IconChecklist,
  IconDots,
  IconFlag3,
  IconPencil,
  IconQuestionMark,
  IconSearch,
  type TablerIcon,
} from "@tabler/icons-react";
import type { PhaseKind } from "./api";

export const PHASE_ICONS: Record<PhaseKind, TablerIcon> = {
  explore: IconSearch,
  reproduce: IconBug,
  change: IconPencil,
  verify: IconChecklist,
  wrap_up: IconFlag3,
  other: IconDots,
  unclear: IconQuestionMark,
};
