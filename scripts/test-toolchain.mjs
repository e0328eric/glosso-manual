// Run the toolchain workflows printed in the manual on a supported native host.
// node scripts/test-toolchain.mjs [path/to/glosso]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const compiler = process.argv[2] ? resolve(process.argv[2]) :
  resolve(root, "../glosso-qbe/build/bin", process.platform === "win32" ? "glosso.exe" : "glosso");
const source = ["sections_ref_programs.glo", "sections_ref_systems.glo"]
  .map(file => readFileSync(join(root, "src", file), "utf8").replaceAll("\r\n", "\n")).join("\n");
const blocks = new Map();
for (const chapter of source.matchAll(/^render_section_(\d+) :: \(\) \{\n([\s\S]*?)^\}/gm)) {
  for (const block of chapter[2].matchAll(/code_block\(\s*(\d+),\s*"(\w+)",\s*#string\n((?:[ \t]*\\\\.*\n)+)/g)) {
    blocks.set(chapter[1] + ":" + block[1], {
      language: block[2], text: block[3].replace(/^[ \t]*\\\\/gm, ""),
    });
  }
}

const base = join(root, "build/toolchain-tests");
mkdirSync(base, { recursive: true });
const work = mkdtempSync(join(base, "run-"));

function blockAt(key, language) {
  const block = blocks.get(key);
  assert.equal(block?.language, language, "Missing " + language + " block at " + key);
  return block.text;
}

function stage(key, language, name) {
  writeFileSync(join(work, name), blockAt(key, language));
}

function run(program, args) {
  const result = spawnSync(program, args, { cwd: work, encoding: "utf8", timeout: 180_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return result;
}

// Current transcripts use plain, space-delimited arguments. Pass them directly
// to the executable and compare each command's stdout with the printed lines.
function transcript(key, crossX86 = false) {
  const lines = blockAt(key, "text").trimEnd().split("\n");
  for (let i = 0; i < lines.length;) {
    const line = lines[i++];
    assert(line.startsWith("$ "), key + " expected a command: " + line);
    const [name, ...args] = line.slice(2).split(/\s+/);
    const expected = [];
    while (i < lines.length && !lines[i].startsWith("$ ")) expected.push(lines[i++]);

    let program;
    if (name === "glosso") {
      program = compiler;
      if (crossX86) args.splice(1, 0, "--target=x86_64-linux-musl");
    } else if (name === "node") {
      program = process.execPath;
    } else {
      assert.match(name, /^\.\/[\w-]+\.exe$/);
      if (crossX86) continue;
      program = join(work, name);
    }
    const result = run(program, args);
    assert.equal(result.status, 0, key + " " + line + "\n" + result.stderr);
    assert.equal(result.stdout.replaceAll("\r\n", "\n").trimEnd(), expected.join("\n"), key + " " + line);
  }
}

function read(name) {
  return readFileSync(join(work, name));
}

function checkElf(name, machine, kind) {
  const bytes = read(name);
  assert.deepEqual([...bytes.subarray(0, 6)], [0x7f, 0x45, 0x4c, 0x46, 2, 1], name + " is not ELF64 little-endian");
  assert.equal(bytes.readUInt16LE(16), kind, name + " ELF file type");
  assert.equal(bytes.readUInt16LE(18), machine, name + " ELF machine");
}

try {
  stage("16:14", "glosso", "pair.glo");
  transcript("16:15");
  transcript("16:18");
  stage("17:11", "glosso", "twice.glo");
  transcript("17:12");
  assert.match(read("twice.ssa").toString(), /export function w \$glo_twice\(w %a0\)/);

  stage("84:13", "glosso", "scale.glo");
  stage("84:14", "c", "client.c");
  transcript("84:15");

  stage("86:15", "asm", "answer.s");
  stage("86:17", "c", "check.c");
  const crossX86 = process.arch !== "x64";
  transcript("86:18", crossX86);
  if (crossX86) checkElf("check.exe", 62, 2);

  // Make the documented assembler reject one deliberately unknown mnemonic.
  const invalid = blockAt("86:15", "asm").replace("mov eax, 42", "invalid_instruction eax, 42");
  writeFileSync(join(work, "invalid.s"), invalid);
  const rejected = run(compiler, ["cc", "--target=x86_64-windows-msvc", "-c", "invalid.s", "-o", "invalid.o"]);
  assert.notEqual(rejected.status, 0, "Invalid instruction assembled successfully");
  assert.match(rejected.stderr, /unknown instruction.*invalid_instruction/i);

  stage("88:11", "glosso", "measure.glo");
  transcript("88:12");
  assert.equal(read("measure.obj").readUInt16LE(0), 0x8664, "Expected an AMD64 COFF object");
  checkElf("measure-arm.o", 183, 1);
  checkElf("measure-rv.o", 243, 1);

  stage("89:7", "glosso", "add.glo");
  stage("89:10", "javascript", "host.mjs");
  transcript("89:8");
  transcript("89:11");

  stage("91:3", "c", "temperature.h");
  stage("91:4", "c", "temperature.c");
  stage("91:5", "c", "weather.c");
  transcript("91:6");
  transcript("91:18");
  assert.deepEqual([...read("temperature.wasm.o").subarray(0, 8)], [0, 97, 115, 109, 1, 0, 0, 0]);
  console.log("Toolchain checks passed for chapters 16, 17, 84, 86, 88, 89 and 91.");
} finally {
  rmSync(work, { recursive: true, force: true });
}
