import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { collections, isExcluded, loadSelection } from "./selection.ts";

// usage: node important.ts <venv-python> <irctest-checkout>  (prints one pytest node id per line)
const [python = "", vendor = ""] = process.argv.slice(2);
const selection = loadSelection(join(import.meta.dirname, "..", "important.json"));
const ids = new Set<string>();

for (const collection of collections(selection)) {
  const args = ["-m", "pytest", "--collect-only", "-q", "-p", "no:cacheprovider", "--controller", "irctest.controllers.external_server", "-m", collection.marker, ...collection.paths];
  const run = spawnSync(python, args, { cwd: vendor, encoding: "utf8", env: { ...process.env, IRCTEST_SERVER_HOSTNAME: "127.0.0.1", IRCTEST_SERVER_PORT: "1" } });

  // exit 5 is "no tests collected", which is a valid (empty) answer
  if (run.status !== 0 && run.status !== 5) {
    console.error(run.stdout, run.stderr);
    process.exit(1);
  }

  for (const line of run.stdout.split("\n")) {
    if (line.startsWith("irctest/") && line.includes("::") && !isExcluded(selection, line)) {
      ids.add(line);
    }
  }
}

console.log([...ids].sort().join("\n"));
