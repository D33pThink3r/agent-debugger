// One SWE-agent tool call, split into the tool's name and its named arguments.
export interface FunctionCall {
  name: string; // the tool, like "open"
  args: { name: string; value: string }[]; // in the order the agent gave them
}

// Each SWE-agent tool's parameters, in order. Optional ones ([<line_number>] in SWE-agent's
// docs) are often left out, so only the arguments actually given get a name.
// Keep in sync with FUNCTION_CALLS in backend/parse.py: a tool listed there is a function call.
const PARAMS: Record<string, string[]> = {
  open: ["path", "line_number"],
  goto: ["line_number"],
  scroll_up: [],
  scroll_down: [],
  create: ["filename"],
  submit: [],
  search_dir: ["search_term", "dir"],
  search_file: ["search_term", "file"],
  find_file: ["file_name", "dir"],
};

// One argument: a quoted chunk ("def main" or 'def main') or a run of non-spaces.
const TOKEN = /"([^"]*)"|'([^']*)'|(\S+)/g;

/** Split a call like `open src/app.py 120` into its tool name and named arguments. */
export function parseFunctionCall(command: string): FunctionCall {
  const tokens = [...command.trim().matchAll(TOKEN)].map(
    (m) => m[1] ?? m[2] ?? m[3] ?? "",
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
