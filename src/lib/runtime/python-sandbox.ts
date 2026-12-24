import { execFileSync } from "node:child_process";

export type PythonRunResult =
  | { ok: true; output: unknown; stdout: string }
  | { ok: false; error: string };

/**
 * Server-side Python 3 execution helper for verifying and running heavy left-track
 * numerical/optimization scripts that return JSON on stdout.
 * Never touches DOM or UI code.
 */
export function runPythonComputeScript(
  script: string,
  stdinJson: unknown,
  timeoutMs = 5000,
): PythonRunResult {
  try {
    const stdout = execFileSync("python3", ["-c", script], {
      input: JSON.stringify(stdinJson),
      encoding: "utf-8",
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
    });
    const trimmed = stdout.trim();
    const parsed: unknown = JSON.parse(trimmed);
    return { ok: true, output: parsed, stdout: trimmed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
