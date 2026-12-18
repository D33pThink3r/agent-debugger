import { useRef, useState, type DragEvent } from "react";
import { FileButton, Text, UnstyledButton } from "@mantine/core";
import { IconFileUpload } from "@tabler/icons-react";
import { DROP_ICON, WEIGHT } from "./theme";
import classes from "./FileDropZone.module.css";

interface FileDropZoneProps {
  onFiles: (files: File[]) => void; // the files dropped or chosen, at least one
}

// A large button for run files: drop files on it, or click it (or press Enter or Space) to
// choose them, so it works without a mouse (§1 keyboard). Based on Demir's draft.
export function FileDropZone({ onFiles }: FileDropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  // Empties the hidden file input after each choice, so the same file can be chosen again.
  const resetRef = useRef<() => void>(null);

  function handleDragOver(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
    e.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(e: DragEvent<HTMLElement>) {
    // Moving onto the icon or the text inside also fires dragleave; only leaving the zone counts.
    if (
      e.relatedTarget instanceof Node &&
      e.currentTarget.contains(e.relatedTarget)
    )
      return;
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const dropped = Array.from(e.dataTransfer.files);
    if (dropped.length) onFiles(dropped);
  }

  function handleChosen(files: File[]) {
    resetRef.current?.();
    if (files.length) onFiles(files);
  }

  return (
    <FileButton
      multiple
      accept=".json,.jsonl,application/json"
      resetRef={resetRef}
      onChange={handleChosen}
    >
      {(props) => (
        <UnstyledButton
          {...props}
          className={classes.zone}
          data-dragging={isDragging || undefined}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {/* An icon with words, never an icon alone (§2 icons). Spans, because a button
              may only hold inline content. */}
          <IconFileUpload {...DROP_ICON} className={classes.icon} aria-hidden />
          <Text span fw={WEIGHT.medium}>
            Drop files here, or choose them
          </Text>
          <Text span size="sm" c="dimmed">
            Run files (.json) or Claude Code transcripts (.jsonl, in
            ~/.claude/projects), one run per file
          </Text>
        </UnstyledButton>
      )}
    </FileButton>
  );
}
