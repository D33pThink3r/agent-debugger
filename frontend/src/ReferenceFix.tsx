// The "Reference fix" tab beside the final patch (C3): the task's correct patch, and where
// each file of the final patch is against it, in words.
import { Stack, Text } from "@mantine/core";
import type { ReferenceComparison, RunOutcome } from "./api";
import { ArtifactText } from "./ArtifactText";
import { describePlacement } from "./outcomeText";
import { FileHunks, FileList } from "./PatchHunks";

type Placement = ReferenceComparison["files"][number];

// A final-patch file the reference fix doesn't change: its path and the words only, laid
// out as a reference file's.
function PlacementOnly({ placement }: { placement: Placement }) {
  return (
    <FileHunks
      file={{ path: placement.path, scratch: false, hunks: [] }}
      note={describePlacement(placement)}
    />
  );
}

export function ReferenceFixPanel({ outcome }: { outcome: RunOutcome }) {
  const reference = outcome.reference;
  if (!reference) return <Text size="sm">Reference fix unavailable</Text>;
  if (!reference.found)
    return <Text size="sm">No reference fix for this task</Text>;
  if (!reference.files)
    return (
      <Stack gap="xs">
        <Text size="sm">Couldn’t read the reference fix</Text>
        <ArtifactText
          runId={outcome.run_id}
          name="reference_patch"
          label="Open raw reference fix"
        />
      </Stack>
    );
  const compared = reference.files.filter((file) => !file.ignored);
  const ignored = reference.files.filter((file) => file.ignored);
  const placements = new Map(
    (outcome.reference_comparison?.files ?? []).map((file) => [
      file.path,
      file,
    ]),
  );
  // The comparison's order (the final patch's files first), then any reference file it
  // doesn't list, such as when there is no final patch to compare with.
  const order = [
    ...placements.keys(),
    ...compared
      .map((file) => file.path)
      .filter((path) => !placements.has(path)),
  ];
  return (
    <Stack gap="md">
      {!outcome.reference_comparison && (
        <Text size="sm">Not compared with the final patch</Text>
      )}
      {order.map((path) => {
        const placement = placements.get(path);
        const file = compared.find((candidate) => candidate.path === path);
        if (!file)
          return placement ? (
            <PlacementOnly key={path} placement={placement} />
          ) : null;
        // The words under the path, before the hunks, so the answer to "is the change
        // where the fix belongs?" is read first (§2 visual hierarchy).
        return (
          <FileHunks
            key={path}
            file={file}
            note={placement ? describePlacement(placement) : undefined}
          />
        );
      })}
      {compared.length === 0 &&
        placements.size === 0 &&
        (ignored.length > 0 ? (
          <Text size="sm">
            The reference fix changes only files that aren’t compared
          </Text>
        ) : (
          <Text size="sm">The reference fix changes no files</Text>
        ))}
      {ignored.length > 0 && (
        <Stack gap="xs">
          <Text component="h4" size="sm" c="dimmed" m={0}>
            Also changed by the reference (not compared)
          </Text>
          <FileList files={ignored} />
        </Stack>
      )}
    </Stack>
  );
}
