import { spawnSync, SpawnSyncOptionsWithStringEncoding } from "child_process";
import { closeSync, mkdtempSync, openSync, rmdirSync, unlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

// The whole native comparison corpus can exceed a command-line argument.
// Feed large inputs through a regular descriptor to avoid synchronous pipe
// stalls. The child still reads exactly the original bytes from stdin.
export function nativeWithStdin(binary: string, argv: string[],
  options: SpawnSyncOptionsWithStringEncoding & { input: string }) {
  if (Buffer.byteLength(options.input) < 65536) return spawnSync(binary, argv, options);
  const { input, ...rest } = options;
  const directory = mkdtempSync(join(tmpdir(), "prophet-reference-"));
  const file = join(directory, "stdin");
  try {
    writeFileSync(file, input, { mode: 0o600 });
    const fd = openSync(file, "r");
    try {
      return spawnSync(binary, argv, { ...rest, stdio: [fd, "pipe", "pipe"] });
    } finally {
      closeSync(fd);
    }
  } finally {
    try { unlinkSync(file); } finally { rmdirSync(directory); }
  }
}
