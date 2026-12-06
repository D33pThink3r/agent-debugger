export interface FunctionCall {
  name: string;
  args: { name: string; value: string }[];
}

// SWE-agent's parameter names, written out where it abbreviates (dir → directory) and spelled
// one way where it isn't consistent (filename, file_name → file_name).
// Keep in sync with FUNCTION_CALLS in backend/parse.py.
const PARAMS: Record<string, string[]> = {
  open: ["path", "line_number"],
  goto: ["line_number"],
  scroll_up: [],
  scroll_down: [],
  create: ["file_name"],
  submit: [],
  search_dir: ["search_term", "directory"],
  search_file: ["search_term", "file"],
  find_file: ["file_name", "directory"],
};

// A double-quoted chunk that may hold \", a single-quoted chunk, or a run of non-spaces.
const ARG_TOKEN = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;

// "line_number" → "Line number".
export function getArgLabel(name: string): string {
  const words = name.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Only the first line is the call; the popup shows the whole text under "As called".
export function parseFunctionCall(command: string): FunctionCall {
  const firstLine = command.trim().split("\n")[0];
  const tokens = [...firstLine.matchAll(ARG_TOKEN)].map((m) =>
    m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : (m[2] ?? m[3] ?? ""),
  );
  const [name = "", ...values] = tokens;
  const params = PARAMS[name] ?? [];
  return {
    name,
    args: values.map((value, i) => ({
      name: params[i] ?? `argument ${i + 1}`,
      value,
    })),
  };
}
