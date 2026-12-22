import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

// Above hep's own bound on a token refresh, as hep configures Codex. A timeout or
// abort sends SIGTERM: hep first stores a sign-in Accounts already rotated. Killed
// before that (SIGKILL), it would lose the person's hepos session.
const timeout = 60_000;

// No shell or interactive prompts. A rejected execFile Promise can expose both
// stdout (a token) and stderr, so never forward the subprocess error to the host.
export function hep(args, signal, file = "hep") {
  return new Promise(resolve => {
    const child = execFile(file, args, { timeout, signal, maxBuffer: 128 * 1024 }, (error, stdout) => {
      if (error?.code === "ENOENT" && file === "hep") resolve(hep(args, signal, join(homedir(), ".local/bin/hep")));
      else resolve(error ? undefined : stdout);
    });
    child.stdin?.end();
  });
}
