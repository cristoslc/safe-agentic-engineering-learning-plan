// The commit the run describes. Shared so the local and live reports agree on
// which build they are talking about.

import { execFileSync } from "node:child_process";

export function gitShortSha(root) {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    return "unknown";
  }
}
