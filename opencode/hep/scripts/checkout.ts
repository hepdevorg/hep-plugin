// The checkout a Node.js harness works in, for Brain setup.
import { execFile } from "node:child_process";
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { Checkout } from "./brain-setup.ts";

const run = promisify(execFile);
const limit = 1024 * 1024;
export const checkout: Checkout = {
  git: (cwd, ...args) => run("git", args, { cwd, maxBuffer: limit }).then(({ stdout }) => stdout, () => undefined),
  exists: async path => existsSync(path),
  async small(path, most = limit, link = false) {
    try {
      const stat = link ? statSync(path) : lstatSync(path);
      return stat.isFile() && stat.size <= most ? readFileSync(path, "utf8") : "";
    } catch { return ""; }
  },
  async stamp(path) {
    try {
      const { ino, size, mtimeMs, ctimeMs } = lstatSync(path);
      return `${ino} ${size} ${mtimeMs} ${ctimeMs}`;
    } catch { return ""; }
  },
  async configuration() {
    const base = process.env.XDG_CONFIG_HOME;
    return join(base && isAbsolute(base) ? base : join(homedir(), ".config"), "hep");
  },
};
