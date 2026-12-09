// Check every example in the manual with a compiler:
// node scripts/test-examples.mjs [path/to/glosso] [chapter ...]
//
// Each `glosso` code block of src/sections_*.glo is compiled. A block that
// declares `main` is run, and its standard output must equal the "text" block
// that immediately follows it, unless that block is a transcript (it starts
// with "$ ") or a diagnostic (it starts with "//"). A block without `main` is
// compiled to an object file. A block whose first line is `// name.glo` is
// saved under that name, so later blocks of the same chapter can import it.
// Named C sources and headers are staged alongside the Glosso examples,
// where Bindgen and compile_c_archive can read them during compilation.
// Blocks listed in scripts/tests/manual-fragments.txt ("chapter:index") are
// deliberately incomplete; they are saved but not compiled.
// `// Platform: Linux` restricts an example to that host; `// Output: Linux`
// restricts its sample-output comparison. Windows and macOS are also supported.
// A block with a line `// Does not compile` must fail to compile, and every
// line starting with `error` or `warning` in the "text" block that follows it
// must appear in the compiler's diagnostics, and so must each location line
// `--> name.glo:LINE:COLUMN` (name it with a first line `// name.glo`).
// MANUAL_EXAMPLE_DIR=dir keeps the outputs and the cache in dir instead of
// build/example-tests (for runs in parallel).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const executableSuffix = process.platform === "win32" ? ".exe" : "";
const compiler = process.argv[2] ? resolve(process.argv[2]) : `glosso${executableSuffix}`;
const wanted = new Set(process.argv.slice(3));
const hostPlatform = ({ win32: "windows", linux: "linux", darwin: "darwin" })[process.platform] ?? process.platform;
function examplePlatform(text, kind) {
  const label = kind === "target" ? "Platform" : "Output";
  const marker = text.match(new RegExp(`^// ${label}: (\\S+)\\s*$`, "m"));
  if (!marker) return null;
  const platform = ({ Linux: "linux", Windows: "windows", macOS: "darwin" })[marker[1]];
  assert(platform, `Unknown example platform: ${marker[1]}`);
  return platform;
}
const outputDirectory = process.env.MANUAL_EXAMPLE_DIR ? resolve(process.env.MANUAL_EXAMPLE_DIR) : join(root, "build", "example-tests");
const cacheDirectory = join(outputDirectory, "cache");
mkdirSync(cacheDirectory, { recursive: true });

const fragments = new Set(readFileSync(join(root, "scripts", "tests", "manual-fragments.txt"), "utf8")
  .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#")));

// The chapters, in file order: { number, blocks: [{ index, language, text }] }.
const chapters = [];
for (const file of readdirSync(join(root, "src")).filter(name => /^sections_.*\.glo$/.test(name)).sort()) {
  const source = readFileSync(join(root, "src", file), "utf8").replace(/\r\n/g, "\n");
  const starts = [...source.matchAll(/^render_section_(\d+) :: \(\) \{$/gm)];
  starts.forEach((start, n) => {
    const body = source.slice(start.index, n + 1 < starts.length ? starts[n + 1].index : source.length);
    const blocks = [...body.matchAll(/code_block\(\s*(\d+),\s*"(\w+)",\s*#string\n((?:[ \t]*\\\\.*\n)+)/g)]
      .map(match => ({
        index: Number(match[1]),
        language: match[2],
        text: match[3].replace(/\n$/, "").split("\n").map(line => line.replace(/^[ \t]*\\\\/, "")).join("\n") + "\n",
      }));
    chapters.push({ number: start[1], blocks });
  });
}

function run(executable, args, cwd) {
  return new Promise(resolvePromise => {
    const child = spawn(executable, args, { cwd, env: process.env });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
    const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
    child.on("error", error => { clearTimeout(timer); resolvePromise({ status: -1, stdout, stderr: String(error) }); });
    child.on("close", (status, signal) => { clearTimeout(timer); resolvePromise({ status, signal, stdout, stderr }); });
  });
}

// Blocks of one chapter run in order, because later blocks may import files
// saved by earlier ones; chapters run in parallel.
async function checkChapter(chapter) {
  const failures = [];
  let checked = 0;
  let skippedTarget = 0;
  let skippedOutput = 0;
  const directory = join(outputDirectory, `s${chapter.number}`);
  mkdirSync(directory, { recursive: true });
  for (const [position, block] of chapter.blocks.entries()) {
    if (block.language === "c") {
      const fixture = block.text.split("\n", 1)[0].match(/^\/\/ ([\w-]+\.(?:c|h))$/);
      if (fixture) writeFileSync(join(directory, fixture[1]), block.text);
      continue;
    }
    if (block.language !== "glosso") continue;
    const key = `${chapter.number}:${block.index}`;
    const named = block.text.split("\n", 1)[0].match(/^\/\/ (\S+\.glo)\s*$/);
    const name = named ? named[1] : `s${chapter.number}_${block.index}.glo`;
    const path = join(directory, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, block.text);
    if (fragments.has(key)) continue;
    const targetPlatform = examplePlatform(block.text, "target");
    if (targetPlatform && targetPlatform !== hostPlatform) {
      skippedTarget += 1;
      continue;
    }
    checked += 1;
    const hasMain = /^main ::/m.test(block.text);
    const output = path.replace(/\.glo$/, hasMain ? `.out${executableSuffix}` : ".o");
    const args = ["compile", "--color", "never", "--cache-dir", cacheDirectory];
    if (!hasMain) args.push("--no-main", "--backend", "object");
    const compiled = await run(compiler, [...args, path, "-o", output], directory);
    if (/^\/\/ Does not compile\s*$/m.test(block.text)) {
      const next = chapter.blocks[position + 1];
      const diagnostic = next && next.language === "text" && next.index === block.index + 1 ? next.text : "";
      if (compiled.status === -1) failures.push(`${key}: the compiler did not run: ${compiled.stderr}`);
      else if (compiled.status === 0) failures.push(`${key} compiles, but it is marked "Does not compile"`);
      // A location line `--> name.glo:3:14` names the saved file: the
      // compiler prints its whole path, which ends the same way.
      for (const match of diagnostic.matchAll(/^\s*--> (\S+:\d+:\d+)\s*$/gm)) {
        if (!compiled.stderr.includes(`/${match[1]}`))
          failures.push(`${key}: the compiler reports no error at ${match[1]}\n  it reports\n    ${compiled.stderr.trim().split("\n").join("\n    ")}`);
      }
      for (const line of diagnostic.split("\n").filter(line => /^(error|warning)/.test(line.trim()))) {
        if (!compiled.stderr.includes(line.trim()))
          failures.push(`${key}: the compiler does not report\n    ${line.trim()}\n  it reports\n    ${compiled.stderr.trim().split("\n").join("\n    ")}`);
      }
      continue;
    }
    if (compiled.status !== 0) {
      const errors = compiled.stderr.split("\n").filter(line => /^(error|note|help)/.test(line)).join("\n    ");
      failures.push(`${key} does not compile\n    ${errors || compiled.stderr.trim()}`);
      continue;
    }
    if (!hasMain) continue;
    const next = chapter.blocks[position + 1];
    const expected = next && next.language === "text" && next.index === block.index + 1 ? next.text : null;
    const result = await run(output, [], directory);
    const outputPlatform = examplePlatform(block.text, "output");
    if (outputPlatform && outputPlatform !== hostPlatform) {
      skippedOutput += 1;
      if (result.status !== 0) failures.push(`${key} failed on ${hostPlatform}: ${result.stderr.trim()}`);
      continue;
    }
    if (expected === null || expected.startsWith("$ ") || expected.startsWith("//")) continue;
    const expectedStatus = Number(block.text.match(/^\/\/ Exit: (\d+)$/m)?.[1] ?? 0);
    if (result.status !== expectedStatus) {
      failures.push(`${key} exited with ${result.signal ?? result.status}, expected ${expectedStatus}: ${result.stderr.trim()}`);
    }
    const actual = result.stdout.replace(/\r\n/g, "\n");
    if (actual !== expected) failures.push(`${key} prints\n${actual}--- instead of\n${expected}---`);
  }
  return { checked, failures, skippedTarget, skippedOutput };
}

const selected = chapters.filter(chapter => wanted.size === 0 || wanted.has(chapter.number));
assert.ok(selected.length > 0, "no chapters selected");
const results = new Array(selected.length);
let next = 0;
async function worker() {
  while (next < selected.length) {
    const position = next++;
    results[position] = await checkChapter(selected[position]);
  }
}
await Promise.all(Array.from({ length: Math.max(1, Math.min(8, availableParallelism() >> 1)) }, worker));

const failures = results.flatMap(result => result.failures);
const checked = results.reduce((sum, result) => sum + result.checked, 0);
for (const failure of failures) console.error(failure);
assert.equal(failures.length, 0, `${failures.length} of ${checked} examples failed`);
const skippedTarget = results.reduce((sum, result) => sum + result.skippedTarget, 0);
const skippedOutput = results.reduce((sum, result) => sum + result.skippedOutput, 0);
console.log(`Example checks passed: ${checked} examples in ${selected.length} chapters compile and matching-platform sample outputs agree; ${skippedTarget} target-specific examples skipped, ${skippedOutput} other-platform sample outputs not compared.`);
