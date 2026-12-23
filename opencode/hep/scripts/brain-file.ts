// What .brain.yaml says about Brain, by the same rule as scripts/brain-line. No imports: every
// TypeScript part of the plugin loads this.
//
// The file is the repository's own text: take nothing from it but whether `enabled: false` turns
// Brain off, and a valid project slug. The caller checks that it is a file of up to 16 KB.
export function readBrainFile(text: string): { off?: true; project?: string } {
  if (/^(["']?)enabled\1[ \t]*:[ \t]*(?:false|False|FALSE)[ \t\r]*(?:[ \t]#.*)?$/m.test(text)) return { off: true };
  const row = /^project:.*$/m.exec(text)?.[0] ?? "";
  return { project: /^project:\s*(["']?)([a-z0-9][a-z0-9-]{0,62})\1\s*(?:\s#.*)?$/.exec(row)?.[2] };
}
