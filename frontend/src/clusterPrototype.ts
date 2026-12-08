// PROTOTYPE (spike, never merge): fake phases and clusters from simple rules, so the cluster
// graph layouts can be tried on real runs before the AI finds the real ones.
// Question: can ELK + React Flow draw clusters readably, fast and deterministically?

import { isTask, type Aen } from "./aens";
import type { Step } from "./api";
import { getProvenance } from "./provenance";

export type PhaseKind =
  | "explore"
  | "reproduce"
  | "change"
  | "verify"
  | "wrap up"
  | "other";

export interface Phase {
  kind: PhaseKind;
  aens: number[]; // AEN indexes, consecutive
  cluster: number;
  returnTo: number | null; // the phase index this returns to, if any
  loop: boolean;
}

export interface Cluster {
  id: number;
  kind: PhaseKind;
  file: string | null; // the main file, as the cluster's name
  aens: number[]; // AEN indexes, in run order (need not be consecutive)
  phases: number[];
}

export interface Clustering {
  phases: Phase[];
  clusters: Cluster[];
  clusterOf: number[]; // per AEN; -1 for the task
}

const EXPLORE = new Set([
  "open", "goto", "scroll_up", "scroll_down", "search_dir", "search_file",
  "find_file", "ls", "cat", "grep", "find", "head", "tail", "read", "glob",
  "ls", "webfetch", "websearch", "task",
]);

function firstWord(text: string | null): string {
  return (text ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

function stepKind(step: Step): PhaseKind | null {
  if (step.kind === "message") return null; // joins the phase it is in
  if (step.kind === "edit") return "change";
  // "cd dir && go test" is about the part after the cd.
  const cmd = (step.command ?? "").replace(/^cd\s+\S+\s*&&\s*/, "");
  const word = firstWord(cmd);
  if (word === "todowrite") return "other";
  if (/^git\s+(status|diff|log|show|blame|branch)/.test(cmd)) return "explore";
  if (word === "submit") return "wrap up";
  if (word === "rm") return "wrap up";
  if (["edit", "write", "multiedit", "str_replace_editor"].includes(word))
    return "change";
  if (word === "create")
    return /repro|test|debug/i.test(cmd) ? "reproduce" : "change";
  if (/pytest|unittest|tox|npm test|go (test|build|vet)|make test|cargo test|mise run|lint/i.test(cmd))
    return "verify";
  if (/repro|debug/i.test(cmd)) return "reproduce";
  if (word === "python" || word === "python3" || word === "bash")
    return "verify";
  if (word.startsWith("git")) return "wrap up";
  if (EXPLORE.has(word)) return "explore";
  return "other";
}

// The file a step names: SWE-agent's output header (provenance), else a path in the command
// such as Claude Code's Read "/a/b/c.go".
function namedFile(step: Step): string | null {
  const m = (step.command ?? "").match(/[\w./-]*\/[\w.-]+\.\w+/);
  return m ? m[0] : null;
}

function stepLabel(step: Step): string {
  if (!step.command) return "message";
  return step.command.trim().split(/\s+/).slice(0, 2).join(" ");
}

// byKind: one cluster per phase kind, ignoring files (at most 6 clusters).
export function getClustering(aens: Aen[], byKind = false): Clustering {
  const provenance = getProvenance(aens);
  const phases: Phase[] = [];
  let current: Phase | null = null;
  aens.forEach((aen, index) => {
    if (isTask(aen)) return;
    const kind = stepKind(aen) ?? current?.kind ?? "explore";
    if (current && current.kind === kind) {
      current.aens.push(index);
    } else {
      current = { kind, aens: [index], cluster: -1, returnTo: null, loop: false };
      phases.push(current);
    }
  });

  // A cluster is a phase kind with its main file: phases of the same kind that work mostly
  // on the same file are one cluster, so a phase with the same key returns to it.
  const clusters: Cluster[] = [];
  const byKey = new Map<string, number>();
  const labelsOf = new Map<number, Set<string>>(); // cluster -> step labels seen
  phases.forEach((phase, p) => {
    const counts = new Map<string, number>();
    for (const i of phase.aens) {
      const path = provenance.files[i]?.path ?? namedFile(aens[i] as Step);
      if (path) counts.set(path, (counts.get(path) ?? 0) + 1);
    }
    const file =
      [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ??
      null;
    const key = byKind ? phase.kind : `${phase.kind}|${file ?? ""}`;
    let id = byKey.get(key);
    const labels = phase.aens.map((i) => stepLabel(aens[i] as Step));
    if (id === undefined) {
      id = clusters.length;
      byKey.set(key, id);
      clusters.push({ id, kind: phase.kind, file, aens: [], phases: [] });
      labelsOf.set(id, new Set());
    } else {
      const cluster = clusters[id];
      phase.returnTo = cluster.phases[cluster.phases.length - 1];
      // A loop: nothing changed since the cluster's last phase (no change phase between)
      // and every step label of this phase was already seen in the cluster.
      const seen = labelsOf.get(id)!;
      const between = phases.slice(phase.returnTo + 1, p);
      const changed = between.some((q) => q.kind === "change") || phase.kind === "change";
      phase.loop = !changed && labels.every((label) => seen.has(label));
    }
    phase.cluster = id;
    clusters[id].aens.push(...phase.aens);
    clusters[id].phases.push(p);
    labels.forEach((label) => labelsOf.get(id)!.add(label));
  });

  const clusterOf = aens.map(() => -1);
  clusters.forEach((c) => c.aens.forEach((i) => (clusterOf[i] = c.id)));
  return { phases, clusters, clusterOf };
}

export function shortFile(path: string | null): string {
  if (!path) return "";
  const parts = path.split("/");
  return parts[parts.length - 1];
}
