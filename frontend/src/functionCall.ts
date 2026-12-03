// One SWE-agent tool call, split into the tool's name and its named arguments.
export interface FunctionCall {
  name: string; // the tool, like "open"
  args: { name: string; value: string }[]; // in the order the agent gave them
}

// Each SWE-agent tool's parameters, in order. Optional ones ([<line_number>] in SWE-agent's
// docs) are often left out, so only the arguments actually given get a name. The names
// follow SWE-agent's, written out where it abbreviates (dir → directory) and spelled one
// way where it isn't consistent (filename, file_name → file_name), because people read them.
// Keep in sync with FUNCTION_CALLS in backend/parse.py: a tool listed there is a function call.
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

// One argument: a double-quoted chunk that may hold \" ("name=\"x\""), a single-quoted
// chunk ('def main'), or a run of non-spaces.
const ARG_TOKEN = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;

/**
 * An argument name as people read it: "line_number" → "Line number", "argument 2" →
 * "Argument 2". Shared by the card and the popup, so both name an argument the same way.
 */
export function getArgLabel(name: string): string {
  const words = name.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Split a call like `open src/app.py 120` into its tool name and named arguments. Only the
 * first line is the call: words on later lines would otherwise become arguments of the
 * wrong tool. The popup shows the whole text under "As called", so nothing is hidden.
 */
export function parseFunctionCall(command: string): FunctionCall {
  const firstLine = command.trim().split("\n")[0];
  const tokens = [...firstLine.matchAll(ARG_TOKEN)].map((m) =>
    m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : (m[2] ?? m[3] ?? ""),
  );
  const [name = "", ...values] = tokens;
  const params = PARAMS[name] ?? [];
  return {
    name,
    // An argument past the tool's known parameters gets a fallback name, so none is lost.
    args: values.map((value, i) => ({
      name: params[i] ?? `argument ${i + 1}`,
      value,
    })),
  };
}
