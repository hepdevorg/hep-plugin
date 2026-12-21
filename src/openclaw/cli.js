import { execFile } from "node:child_process";

// No shell or interactive prompts. A rejected execFile Promise can expose both
// stdout (a token) and stderr, so never forward the subprocess error to the host.
export function hep(args, signal) {
  return new Promise(resolve => {
    const child = execFile("hep", args, { timeout: 5000, killSignal: "SIGKILL", signal, maxBuffer: 128 * 1024 },
      (error, stdout) => resolve(error ? undefined : stdout));
    child.stdin?.end();
  });
}
