import { Button } from "@mantine/core";
import { TABULAR } from "./theme";

interface StepButtonProps {
  aen: number; // the step's AEN: the task is 0, so it is also the number people read
  centre: number;
  onSelectStep: (aen: number) => void;
}

// A button that selects a step, shared by the flags' evidence and the files' sources
// (§2 consistency). The step being read is marked by aria-current and the filled style,
// not by colour alone (§1).
export function StepButton({ aen, centre, onSelectStep }: StepButtonProps) {
  const current = aen === centre;
  return (
    <Button
      size="xs"
      variant={current ? "filled" : "default"}
      aria-current={current ? "step" : undefined}
      style={TABULAR}
      onClick={() => onSelectStep(aen)}
    >
      Step {aen}
    </Button>
  );
}
