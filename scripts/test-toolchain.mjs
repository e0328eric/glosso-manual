// Run the toolchain workflows printed in the manual on a supported native host.
// node scripts/test-toolchain.mjs [path/to/glosso]
//
// Each workflow stages the files its chapter shows (a block whose first line
// names the file) and replays the chapter's `$ ` transcript with `sh -c`, in a
// directory of its own, with this compiler first on PATH. A command's output
// (standard output and error together) must be the lines printed under it,
// leaving out the compiler's `glosso: ` progress lines, which depend on the
// cache. A command that needs a program this host lacks (wine, wasmtime, a
// qemu runner, node) is skipped with its output.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const compiler = process.argv[2] ? resolve(process.argv[2]) :
  resolve(root, "../glosso/build/bin", process.platform === "win32" ? "glosso.exe" : "glosso");
assert(process.platform === "linux" && process.arch === "x64", "The toolchain transcripts are written on Linux x86-64");

const blocks = new Map();
for (const file of readdirSync(join(root, "src")).filter(name => /^sections_.*\.glo$/.test(name))) {
  const source = readFileSync(join(root, "src", file), "utf8").replaceAll("\r\n", "\n");
  const starts = [...source.matchAll(/^render_section_(\d+) :: \(\) \{$/gm)];
  starts.forEach((start, n) => {
    const body = source.slice(start.index, n + 1 < starts.length ? starts[n + 1].index : source.length);
    for (const block of body.matchAll(/code_block\(\s*(\d+),\s*"(\w+)",\s*#string\n((?:[ \t]*\\\\.*\n)+)/g)) {
      blocks.set(start[1] + ":" + block[1], {
        language: block[2],
        text: block[3].replace(/\n$/, "").split("\n").map(line => line.replace(/^[ \t]*\\\\/, "")).join("\n") + "\n",
      });
    }
  });
}

const base = join(root, "build/toolchain-tests");
mkdirSync(base, { recursive: true });
const bin = mkdtempSync(join(base, "bin-"));
symlinkSync(compiler, join(bin, "glosso"));
const env = { ...process.env, PATH: bin + delimiter + process.env.PATH, GLOSSO_DISABLE_ARTIFACT_CACHE: "1" };

function blockAt(key) {
  const block = blocks.get(key);
  assert(block, "Missing block " + key);
  return block;
}

// The file a block shows, named by its first line (`// name` or `# name`).
function stage(work, key) {
  const { text } = blockAt(key);
  const name = text.split("\n", 1)[0].match(/^(?:\/\/|#) ([\w.-]+)\s*$/)?.[1];
  assert(name, key + " does not start with a file name");
  writeFileSync(join(work, name), text);
}

function available(program) {
  return spawnSync("sh", ["-c", `command -v ${program}`], { env }).status === 0;
}

const progress = line => line.startsWith("glosso: ");
let replayed = 0;
let skipped = 0;

function transcript(work, key) {
  const lines = blockAt(key).text.trimEnd().split("\n");
  for (let i = 0; i < lines.length;) {
    const command = lines[i++].slice(2);
    assert(lines[i - 1].startsWith("$ "), key + " expected a command: " + lines[i - 1]);
    const expected = [];
    while (i < lines.length && !lines[i].startsWith("$ ")) expected.push(lines[i++]);
    const programs = command.split(/&&|\|/).map(part => part.trim().split(/\s+/).find(word => !word.includes("=")));
    if (programs.some(program => program && !program.startsWith("./") && !available(program))) {
      skipped += 1;
      continue;
    }
    const result = spawnSync("sh", ["-c", `{ ${command}; } 2>&1`], { cwd: work, env, encoding: "utf8", timeout: 300_000 });
    assert.ifError(result.error);
    const output = result.stdout.replaceAll("\r\n", "\n").trimEnd();
    const actual = (output === "" ? [] : output.split("\n")).filter(line => !progress(line));
    assert.deepEqual(actual.map(line => line.trimEnd()), expected.filter(line => !progress(line)).map(line => line.trimEnd()),
      key + ": $ " + command);
    replayed += 1;
  }
}

// Blocks are found by chapter and content rather than by index, so that
// editing a chapter does not break the test: a file by the name on its first
// line, a transcript by the start of its first command.
function fileBlock(chapter, name) {
  for (const [key, block] of blocks) {
    if (!key.startsWith(chapter + ":")) continue;
    const first = block.text.split("\n", 1)[0].match(/^(?:\/\/|#) ([\w.-]+)\s*$/)?.[1];
    if (first === name) return key;
  }
  assert.fail(`chapter ${chapter} has no block for ${name}`);
}

function transcriptBlock(chapter, command) {
  for (const [key, block] of blocks) {
    if (key.startsWith(chapter + ":") && block.language === "text" && block.text.startsWith("$ " + command)) return key;
  }
  assert.fail(`chapter ${chapter} has no transcript starting with $ ${command}`);
}

function workflow(name, chapter, files, commands) {
  const work = mkdtempSync(join(base, name + "-"));
  for (const file of files) stage(work, fileBlock(chapter, file));
  for (const command of commands) transcript(work, transcriptBlock(chapter, command));
}

// A Glosso static library called from C, and its IL ("The `glosso` Command").
workflow("library", 19, ["pair.glo", "use_pair.c"], ["glosso compile --backend static-lib pair.glo"]);
// A static and a shared library with C callers ("Exporting to C").
workflow("export", 107, ["scale.glo", "client.c"], ["glosso compile --backend static-lib scale.glo"]);
// glosso cc and glosso ar ("Building Native Code").
workflow("archive", 112, ["celsius.h", "celsius.c", "weather.c"], ["glosso cc -std=c17 -c celsius.c"]);
// Standalone assembly in AT&T and Intel syntax, linked with C.
workflow("assembly", 112, ["answer.s", "answer_intel.s", "check.c"], ["glosso cc -c answer.s"]);
// Objects for other machines ("Targets and Cross Builds").
workflow("cross", 115, ["measure.glo"], ["glosso compile --no-main --backend object --target x86_64-windows-msvc measure.glo"]);
// A freestanding WebAssembly module and its JavaScript host.
workflow("wasm", 116, ["squares.glo", "host.mjs"], ["glosso compile --target wasm32-freestanding"]);

console.log(`Toolchain checks passed: ${replayed} commands replayed from chapters 19, 107, 112, 115 and 116; ${skipped} skipped for a missing program.`);
