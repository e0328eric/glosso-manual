// Run after `glosso compile first.glo -- build`. No packages or browser are required.
// Approximate text metrics exercise the Wasm/Clay ABI, not browser typography.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { Language, Parser, Query } from "../vendor/web-tree-sitter/web-tree-sitter.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = path => readFileSync(join(root, path));
for (const [source, staged] of [
  ["index.html", "dist/index.html"],
  ["app.js", "dist/app.js"],
  ["reference-index.js", "dist/reference-index.js"],
  ["reference-links.js", "dist/reference-links.js"],
  ["tree-sitter/highlights.scm", "dist/highlights.scm"],
  ["tree-sitter/tree-sitter-glosso.wasm", "dist/tree-sitter-glosso.wasm"],
]) assert(read(source).equals(read(staged)), `${staged} is stale; rebuild the manual`);

const { referenceIndex } = await import(
  `data:text/javascript;base64,${read("dist/reference-index.js").toString("base64")}`);
const stdSummaries = [
  ...referenceIndex.modules.map(module => module[1]),
  ...referenceIndex.symbols.map(symbol => symbol[3]),
].join("\n");
assert.doesNotMatch(stdSummaries,
  /embedded Clang frontend|Selection requires Clang|LLVM (?:lowers|recognizes|receives)|LLVM\/GCC constraint strings|llvm\.va_(?:start|end|copy)/i);
assert(referenceIndex.manual[0][1].includes("This chapter gets a first program running."),
  "Chapter search prose was overwritten when its text builder was reused");
for (const [chapter, terms] of [[20, ["gloqbe", "GLOSSO_GLOQBE_TIMING"]],
  [22, ["#module_params"]],
  [60, ["#lazy"]],
  [68, ["where {"]],
  [111, ["#asm", ".att_syntax"]],
  [112, ["glosso cc", "glosso ar"]]]) {
  for (const term of terms) assert(referenceIndex.manual[chapter][1].includes(term),
    `Chapter ${chapter} search index is missing ${term}`);
}
const decoder = new TextDecoder("utf-8", { fatal: true });
let instance;
const memoryView = () => new DataView(instance.exports.memory.buffer);
const textAt = (address, length) => {
  assert(length >= 0 && address + length <= instance.exports.memory.buffer.byteLength,
    `Invalid text slice at ${address}, length ${length}, chapter ${instance.exports.glo_manual_get_section()}`);
  return decoder.decode(new Uint8Array(instance.exports.memory.buffer, address, length));
};
({ instance } = await WebAssembly.instantiate(read("dist/manual.wasm"), {
  env: {
    abort() { throw new Error("The Glosso runtime aborted"); },
    write(file, address, length) {
      const text = textAt(address, length);
      assert.notEqual(file, 2, `Runtime diagnostic: ${text}`);
      return length;
    },
  },
  clay: {
    measureTextFunction(dimensions, textSlice, config) {
      const view = memoryView();
      const text = textAt(view.getUint32(textSlice + 4, true), view.getUint32(textSlice, true));
      const fontSize = view.getUint16(config + 22, true);
      const spacing = view.getUint16(config + 24, true);
      const count = [...text].length;
      view.setFloat32(dimensions, count * fontSize * 0.56 + Math.max(0, count - 1) * spacing, true);
      view.setFloat32(dimensions + 4, fontSize, true);
    },
    queryScrollOffsetFunction(offset) {
      memoryView().setFloat32(offset, 0, true);
      memoryView().setFloat32(offset + 4, 0, true);
    },
  },
}));

// Execute the real browser initialization, so this catches drift in its ABI
// offsets too. The test context supplies only its documented runtime inputs.
const app = read("app.js").toString("utf8");
const signatureHost = { referenceIndex };
runInNewContext(app.slice(app.indexOf("function splitTopLevel("),
  app.indexOf("function searchDocumentation(")) +
  "; this.findSignatures = signatureResults; this.typeKey = value => serializeType(parseType(value));",
  signatureHost);
assert.equal(signatureHost.typeKey("**const s64"), signatureHost.typeKey("* *const s64"));
assert.notEqual(signatureHost.typeKey("*const *s64"), signatureHost.typeKey("**const s64"));
for (const shape of ["*", "[*]", "[]"])
  assert.notEqual(signatureHost.typeKey(`${shape}const s64`), signatureHost.typeKey(`${shape}s64`));
const signatureNames = query => signatureHost.findSignatures(query)
  .map(result => referenceIndex.symbols[result.index][0]);
assert(signatureNames("(*const String_Builder) -> str").includes("String_Builder.to_string"));
assert(!signatureNames("(*String_Builder) -> str").includes("String_Builder.to_string"));
assert(signatureNames("(*String_Builder) -> []u8").includes("String_Builder.to_bytes"));
assert(!signatureNames("(*String_Builder) -> []const u8").includes("String_Builder.to_bytes"));
assert(signatureNames("(*BinaryHeap(s64)) -> ?s64").includes("BinaryHeap($T).pop"));
assert(signatureNames("(*File) -> Fs_Error!_").includes("File.close"));
assert(!signatureNames("(bool) -> bool").includes("sin"));
assert(!signatureNames("(bool) -> bool").includes("sqrt"));
assert(signatureNames("(f64) -> f64").includes("sqrt"));

// A click may press and release between animation frames. Navigation still
// needs both states, even if the browser coalesces the scheduled render.
const pointerRelease = app.match(/window\.addEventListener\("pointerup", event => \{([\s\S]*?)\r?\n\}\);/);
assert(pointerRelease, "Browser pointer release handler was not found");
const observedPointerStates = [];
const pointerHost = {
  pointerDown: true, instance: {}, event: { target: { closest: () => null } },
  nativeSidebar: { contains: () => false }, updatePointer() {},
  renderFrame() { observedPointerStates.push(pointerHost.pointerDown); },
  scheduleRender() { observedPointerStates.push(pointerHost.pointerDown); },
};
runInNewContext(`(() => { ${pointerRelease[1]} })()`, pointerHost);
assert.deepEqual(observedPointerStates, [true, false], "A fast click lost its pressed state");
observedPointerStates.length = 0;
pointerHost.pointerDown = true;
pointerHost.event.target.closest = () => ({});
runInNewContext(`(() => { ${pointerRelease[1]} })()`, pointerHost);
assert.deepEqual(observedPointerStates, [false], "A native link was replaced before its click");
const embeddedQuery = app.match(/const GLOSSO_HIGHLIGHTS_QUERY = ("(?:\\.|[^"\\])*");/);
assert(embeddedQuery, "Embedded highlight query was not found");
const querySource = read("tree-sitter/highlights.scm").toString("utf8");
assert.equal(JSON.parse(embeddedQuery[1]).replaceAll("\r\n", "\n"), querySource.replaceAll("\r\n", "\n"));
assert(!querySource.includes('"#precedence"'), "Removed directives must not be highlighted as valid syntax");
await Parser.init({ locateFile: () => join(root, "vendor/web-tree-sitter/web-tree-sitter.wasm") });
const language = await Language.load(read("tree-sitter/tree-sitter-glosso.wasm"));
const parser = new Parser();
parser.setLanguage(language);
const tree = parser.parse(`
#import "Io";
#module_params(NAME: str, COUNT: s64 = 4, ENABLED := false);
#import "Math/Core" { sqrt, Fractional, Ops.'+', '<->' };
Configured :: #import "counter.glo"(10, STEP = 2) { advance_count };
#export "other.glo"(.COUNT = COUNT, .ENABLED = true);
#import "instances.glo" {};
Geometry :: #import "geometry.glo" { Point };
#import,hide "forum.glo" { Thread };
Spot :: (#import "geometry.glo").Point;
#export "shapes.glo" { Circle };
/* an outer comment /* with a nested one */ still a comment */
#enable(public);
Counter :: struct { value: s64; cached: s64; }
#disable(public);
Aligned :: struct #align 32 { value: s32; }
Packed :: struct #packed #align 2 { value: s32; }
Rows :: struct { items: []struct { v: s64; }; }
libc :: #library "c";
copy_c :: (value: [*]const u8) -> ?[*]u8 #foreign libc "strdup";
Counter ::: {
    make :: () -> #Self_Type { return .{ .value = 0, .cached = 0 }; }
    read :: (#self) -> s64 { return #self.value; }
    increment :: (*#self) { #self.value += 1; }
}
#enable(public,unit);
shared :: () { value := Counter.make(); value.increment(); }
#enable(public,to("reader.glo"));
Reader_Only :: struct { value: s64; }
#disable(public);
cleanup :: () {
    values: [..]s64;
    defer values.free();
    #temp_scope { text := tprint("{}", values.count); }
}
View :: #fn_ptr(input: []const u8) -> []const u8;
fail :: (status: s32) -> #Never { exit(status); }
where_am_i :: () -> Source_Location { return #source_location; }
inspect :: (path: $P, site: Source_Location = #source_location)
 where AsView(P, Path_View) {}
open :: (path: $P, flags: Open_Flags = .None) -> Fs_Error!File

    where AsView(P, Path_View) {}
`);
assert(!tree.rootNode.hasError, "Current language syntax did not parse in Tree-sitter");
for (const source of [
  'Signed :: enum s8 { Negative :: -1; Zero; }',
  'types :: () { Slice :: []const s64; Fixed :: [2]s64; Many :: [*]const u8; Dynamic :: [..]u8; }',
  'main :: () { n := .(.(1, 2), 3); value := n.0.1; }',
  'main :: () { b := Box(f64).{ .value = 1.5 }; }',
  'Rune :: #char "\\u{1f642}";',
  'main :: () { value: s64 = 7; p := &value; q := value.&; *p += 1; q.* += 1; pp := &p; answer := **pp; }',
  'f :: (writable: *s64, readonly: *const s64, nested: **const s64, bytes: []const u8) {}',
  'main :: () { a: ?s64 = ?5; b := ?.(); c: ??s64 = ?null; d := ifx a != null ?a else null; }',
  'f :: (x: ?s64) -> ?s64 { if x == { case ?1..=9; return ?(x? + 1); case ?_; return null; case null; } #pattern ?v := x else { return null; }; return ?v; }',
  'Token :: union u8 #derive(Show) { Eof :: 0; Ident: str :: 7; Number: s64; Plus; Minus :: 20; }',
  'Shape :: union Kind { Circle: s64; Square: s64; Empty; }',
  'Io_Error :: union #derive(Show) s32 { #from read: Read_Error :: 16#100; Closed :: -1; }',
  'twice :: (x: s32) -> s32 #callconv(.C) { return x * 2; }',
  'entry :: () #inline,never #callconv(.Win64) #no_context {}',
  String.raw`add :: (a: s64, b: s64) -> s64 #callconv(.Naked) { #asm {
    \\leaq (%rdi,%rsi), %rax
    \\ret
  } }`,
  'Unary :: #fn_ptr (x: s32) -> s32 #callconv(.SysV) #no_context;',
  'caller :: (at: Source_Location = #caller_location) -> Source_Location { return at; }',
  'forward :: (value: s64, at := #caller_location) {}',
  'Atomic :: struct #align size_of(T) { __value: $T; }',
  '#enable(public,unit) Matrix :: struct { rows: s64; } #disable(public) main :: () { m: Matrix; grid: Matrix(f32, 4, 4); }',
  '[(4)]u8 ::: instance Width { width :: (x: [4]u8) -> s64 { return 4; } }',
  '[2 + 4]u16 ::: instance Width { width :: (x: [6]u16) -> s64 { return 6; } }',
  'f :: (tag: s64) { if tag == { case 1; quoted :: #code if true return 10; else; return; } }',
  'main :: () { print("{} {} {} {}\\n", a++b, a ++ b, a++, ++b); }',
  'main :: () { total := a <.> b <.> c; same := x!=.None; }',
  'a :: () -> s64 { if true leaked :: () -> s64 { return 7; } return 0; }',
  "main :: () { for i: 0..4 k :: 5; for i: 0..n {} z := worker,,'entry; }",
  'total :: (n: s32, ...) -> s64 #callconv(.Win64) { list: Va_List(.Win64); list.start(); return arg(s64, &list); }',
  'Op :: #fn_ptr (ap: *Va_List(.SysV)) -> s64; Other :: Va_List(.C);',
  'Text_Output :: struct #c_call { output_string: (this: *Text_Output, text: cstr16) -> u64 #c_call; }',
  'apply :: (f: (x: s64) -> s64 #c_call, x: s64) -> s64 { return f(x); } pick :: () -> ((x: s64) -> s64 #callconv(.C)) { return twice; }',
  '#assert size_of(*void) == 8, "64-bit only"; #if OUT.os == .Windows { #compile_error "no Windows build"; }',
  '#insert #code { Describe :: typeclass(T: type) { describe :: (x: T) -> str; } };',
  'next: Fixed(N + 1); file: File(.Read | .Write); flag: Flag(!true); sized: Fixed(ifx WIDE 8 else 4);',
  'main :: () { a := Fixed(3).{ .n = 1 }; b := Ring(u8, 3).{}; c := Engine(.Fast).{}; d := Fixed(2).[1, 2]; }',
  'main :: () { color := ifx night .Black else .White; e: *Entry; p := cast(*#align 16 Vector) e; }',
  'Fixed(SIZE + 1) ::: instance Shape { SIZE :: (STEP + 1) * 2; } [Row.{}.cells.count]u8 ::: instance Shape {}',
  'Cell :: union #derive(Show) where Is_Integer(T) { Empty; Full: $T; }',
  'Shape :: typeclass(T: type) #concept where Clone(T) { size :: (x: T) -> s64; }',
  'pick :: (x: $T) -> T where { Is_Integer(T); size_of(T) <= 4; } { return x; }',
  'quoted :: #code if n == { case 1; a(); else; b(); };',
  'name: String; wide: str16; wide_c: cstr16;',
  'Box(c"abc") ::: instance Show2 {}',
]) {
  const current = parser.parse(source);
  assert(!current.rootNode.hasError, "Current syntax did not parse: " + source);
  current.delete();
}
for (const source of [
  'Unary :: #fn_ptr (x: s32) -> s32 #callconv(C);',
  'Token :: union u8 { Eof = 0; }',
  'Token :: union u8 u16 { Eof; }',
  'HERE :: #caller_location;',
  'f :: (at: Source_Location = #caller_location.line) {}',
  'Aligned :: struct #align() {}',
  'Holder :: struct { f: (x: s64) -> s64 #c_call #callconv(.C); }',
]) {
  const invalid = parser.parse(source);
  assert(invalid.rootNode.hasError, "Invalid syntax still parses: " + source);
  invalid.delete();
}
for (const source of [
  'f :: (value: $T) -> T #modify true { return value; }',
  'Box :: struct #modify { T = s64; return true; } { value: $T; }',
  'f :: (value: *mut s64) {}',
  '#load "fragment.glo";',
  'pick :: (x: $T) -> T where N :: size_of(T) { return x; }',
  '#import,only (sqrt) "Math/Core";',
  '#public(unit) shared :: () {}',
  'Box :: struct #specialize { T = s64; return true; } { value: $T; }',
  'read_foo :: (value: $T) -> s64 #specialize #meaningful { T,,foo; } { return value.foo; }',
  'main :: () { has_field := #meaningful { Box(s64),,value; }; }',
  'main :: () { total := 1 Num,,+ 2; }',
  "main :: () { x := a Num,,'mod' b; }",
  '#public Counter :: struct { value: s64; }',
  'Counter :: struct { value: s64; #private cached: s64; }',
  '#memory { reads(source) } view :: (source: []const u8) {}',
  'cleanup :: () { #on_drop_error(resource, error) { report(error); } }',
  'main :: () { Describe :: typeclass(T: type) { describe :: (x: T) -> str; } }',
  'Nothing :: typeclass() { tell :: () -> bool; }',
  '() ::: instance Describe { describe :: (x: ()) -> str { return "unit"; } }',
]) {
  const removed = parser.parse(source);
  assert(removed.rootNode.hasError, "Removed syntax still parses: " + source);
  removed.delete();
}
const query = new Query(language, querySource);
const conventions = parser.parse("twice :: (x: s32) -> s32 #callconv(.C) { return x * 2; }");
const conventionCaptures = query.captures(conventions.rootNode);
assert(conventionCaptures.some(capture =>
  capture.node.text === "#callconv" && capture.name === "attribute"), "#callconv is not highlighted");
assert(conventionCaptures.some(capture =>
  capture.node.parent?.type === "calling_convention" && capture.node.text === "C" &&
  capture.name === "constant"), "A calling convention is not highlighted");
conventions.delete();
const lists = parser.parse("read :: (ap: *Va_List(.Win64)) {}");
assert(query.captures(lists.rootNode).some(capture =>
  capture.node.parent?.type === "calling_convention" && capture.node.text === "Win64" &&
  capture.name === "constant"), "A list's calling convention is not highlighted");
lists.delete();
const locations = parser.parse(
  "caller :: (at: Source_Location = #caller_location) {} main :: () { m: Matrix; grid: Matrix(f32, 2, 2); }");
const locationCaptures = query.captures(locations.rootNode);
assert(locationCaptures.some(capture =>
  capture.node.type === "caller_location_expression" && capture.name === "constant.builtin"),
  "#caller_location is not highlighted");
assert(locationCaptures.some(capture =>
  capture.node.text === "Matrix" && capture.node.parent.type === "named_type" && capture.name === "type"),
  "A Matrix that names a user type is not highlighted as a type");
assert(locationCaptures.some(capture =>
  capture.node.text === "Matrix" && capture.node.parent.type === "generic_type" && capture.name === "type"),
  "Matrix(...) is not highlighted as a type");
locations.delete();
const scopedNames = parser.parse(`
main :: () {
  target := worker,,entry;
  quoted := worker,,'entry;
}
`);
assert(!scopedNames.rootNode.hasError, "Scoped label names did not parse");
const scopedCaptures = query.captures(scopedNames.rootNode);
for (const label of ["entry", "'entry"])
  assert(scopedCaptures.some(capture =>
    capture.node.parent?.type === "nonlocal_label_suffix" &&
    capture.node.text === label && capture.name === "label"), `Unhighlighted label: ${label}`);
scopedNames.delete();

for (const source of [
  'm: Matrix(s64, 2, 3) = #matrix .[1, 2, 3; 4, 5, 6];',
  'main :: () { m := cast(Matrix(s64, 2, 3))#matrix .[1, 2, 3,; 4, 5, 6,;]; }',
  'make :: () -> Matrix(s64, 3, 1) { return #matrix .[1; 2; 3]; }',
  'main :: () { empty: Matrix(s64, 0, 3) = #matrix .[]; }',
  'main :: () { values: [2]Matrix(s64, 1, 2) = .[#matrix .[1, 2], #matrix .[3, 4]]; }',
]) {
  const matrix = parser.parse(source);
  assert(!matrix.rootNode.hasError, `Matrix literal did not parse: ${source}`);
  assert(matrix.rootNode.descendantsOfType("matrix_literal").length > 0);
  assert(query.captures(matrix.rootNode).some(capture =>
    capture.node.text === "#matrix" && capture.name === "attribute"));
  matrix.delete();
}
for (const source of [
  'm: Matrix(s64, 1, 1) = #matrix 1;',
  'm: Matrix(s64, 2, 1) = #matrix .[1;; 2];',
  'values: [2]s64 = .[1; 2];',
]) {
  const invalid = parser.parse(source);
  assert(invalid.rootNode.hasError, `Invalid matrix/array syntax parsed: ${source}`);
  invalid.delete();
}
const prefixedLiterals = parser.parse(String.raw`main :: () {
  terminated := c"hello\0tail";
  bytes := b"é\xFF\u{41}";
}`);
assert(!prefixedLiterals.rootNode.hasError, "C-string and byte-array literals did not parse");
assert.equal(prefixedLiterals.rootNode.descendantsOfType("c_string_literal").length, 1);
assert.equal(prefixedLiterals.rootNode.descendantsOfType("byte_string_literal").length, 1);
for (const literal of prefixedLiterals.rootNode.descendantsOfType(["c_string_literal", "byte_string_literal"]))
  assert(query.captures(prefixedLiterals.rootNode).some(capture =>
    capture.node.id === literal.id && capture.name === "string"));
prefixedLiterals.delete();
assert.equal(query.captures(tree.rootNode).filter(capture =>
  capture.node.text === "#source_location" && capture.name === "constant.builtin").length, 2);
for (const directive of ["#enable", "#disable", "#import", "#export", "#module_params", "#temp_scope"])
  assert(query.captures(tree.rootNode).some(capture =>
    capture.node.text === directive && capture.name === "attribute"), `${directive} is not highlighted`);
assert(query.captures(tree.rootNode).some(capture =>
  capture.node.text.startsWith("/* an outer comment") && capture.name === "comment"),
  "A nested block comment is not one comment");
assert(query.captures(tree.rootNode).some(capture =>
  capture.node.text === "#Self_Type" && capture.name === "type.builtin"));
assert(query.captures(tree.rootNode).some(capture =>
  capture.node.text === "#Never" && capture.name === "type.builtin"));
for (const source of [
  "die :: () #noreturn { exit(1); }",
  'die :: () #noreturn #foreign "c" "abort";',
]) {
  const removed = parser.parse(source);
  assert(removed.rootNode.hasError, "Removed #noreturn still parses; use -> #Never");
  removed.delete();
}


for (const [mode, parameters, level] of [
  ["left", "a: T, b: T", ", 18"],
  ["right", "a: T, b: T", ", 14"],
  ["assign", "a: T, b: T", ", 0"],
  ["prefix", "a: T", ""],
  ["suffix", "a: T", ""],
]) {
  const source = `Custom :: typeclass (T: type) {
    '<>' :: (${parameters}) -> T #operator(${mode}${level});
  }`;
  const current = parser.parse(source);
  assert(!current.rootNode.hasError, `#operator(${mode}${level}) did not parse`);
  assert(query.captures(current.rootNode).some(capture =>
    capture.node.text === "#operator" && capture.name === "attribute"));
  current.delete();
  const removed = parser.parse(source.replace("#operator", "#precedence"));
  assert(removed.rootNode.hasError, `Removed #precedence(${mode}${level}) still parses`);
  removed.delete();
}
// Try-aware operators receive the enclosing carrier through an erased witness.
// Cover both a typeclass signature and an ordinary custom suffix definition.
const tryOperators = parser.parse(`
Try :: typeclass (Carrier: type) {
  '?' :: (#empty: $Target, value: Carrier) -> Try_Branch(Output, Target)
      #operator(suffix, try(Target));
}
'!!' :: (#empty: $Boundary, value: Carrier) -> Try_Branch(Output, Boundary)
    #operator(suffix, try(Boundary)) { return .Continue(value); }
probe :: (value: Carrier) {
  propagated := value?;
  custom := value!!;
  explicit := '?'(Target, value);
  local := #try { value? };
  for i: 0..count lengths[order[i]] = 1;
}
`);
assert(!tryOperators.rootNode.hasError, "Try-aware operators or range loops did not parse");
const tryCaptures = query.captures(tryOperators.rootNode);
assert.equal(tryCaptures.filter(capture =>
  capture.node.text === "try" && capture.name === "attribute").length, 2);
for (const target of tryOperators.rootNode.descendantsOfType("operator_try_modifier")) {
  const identifier = target.childForFieldName("target");
  assert(tryCaptures.some(capture => capture.name === "type" &&
    capture.node.startIndex === identifier.startIndex && capture.node.endIndex === identifier.endIndex),
    `Unhighlighted try boundary: ${identifier.text}`);
}
for (const operator of ["?", "!!"])
  assert(tryCaptures.some(capture => capture.node.text === operator && capture.name === "operator"),
    `Unhighlighted suffix operator: ${operator}`);
const loop = tryOperators.rootNode.descendantsOfType("for_statement")[0];
assert.equal(loop.childForFieldName("value").text, "0..count");
assert.equal(loop.childForFieldName("body").type, "assignment_statement");
for (const modifier of ["prefix, try(Target)", "suffix, try($Target)", "suffix, unknown"]) {
  const invalid = parser.parse(`'?' :: (#empty: $Target, value: Carrier)
    -> Try_Branch(Output, Target) #operator(${modifier});`);
  assert(invalid.rootNode.hasError, `Invalid #operator(${modifier}) still parses`);
  invalid.delete();
}
tryOperators.delete();
query.delete();
tree.delete();
parser.delete();

const initialization = app.match(/function initializeClay\(\) \{[\s\S]*?\r?\n\}\r?\n/);
assert(initialization, "Browser Clay initialization was not found");
const host = {
  instance, memoryView, referenceIndex,
  align: (value, boundary) => Math.ceil(value / boundary) * boundary,
  window: { innerWidth: 1280, innerHeight: 800 }, topbar: { offsetHeight: 64 },
  scratchAddress: 0, searchBridgeAddress: 0,
};
runInNewContext(`${initialization[0]}\ninitializeClay();`, host);

let frames = 0;
let textRuns = [];
function render(width, { x = -1, y = -1, down = 0 } = {}) {
  instance.exports.glo_main(host.scratchAddress, width, 736, x, y, down, 1 / 60);
  const view = memoryView();
  const count = view.getInt32(host.scratchAddress + 4, true);
  const commands = view.getUint32(host.scratchAddress + 8, true);
  assert(count > 0 && count < 100000, `Invalid render-command count: ${count}`);
  assert(commands + count * 72 <= instance.exports.memory.buffer.byteLength);
  const text = [];
  textRuns = [];
  for (let index = 0; index < count; index += 1) {
    const command = commands + index * 72;
    for (const offset of [0, 4, 8, 12])
      assert(Number.isFinite(view.getFloat32(command + offset, true)), "Non-finite layout bounds");
    if (view.getUint8(command + 70) === 3) {
      const value = textAt(view.getUint32(command + 20, true), view.getInt32(command + 16, true));
      const marker = view.getUint32(command + 60, true);
      text.push(value);
      textRuns.push({
        value,
        sourceAddress: view.getUint32(command + 24, true),
        x: view.getFloat32(command, true), y: view.getFloat32(command + 4, true),
        width: view.getFloat32(command + 8, true), height: view.getFloat32(command + 12, true),
        fontSize: view.getUint16(command + 46, true),
        anchor: marker !== 0 && ["symbol-anchor", "anchor-item:"].some(prefix => textAt(marker, prefix.length) === prefix),
        marker: marker !== 0 ? new TextDecoder().decode(new Uint8Array(instance.exports.memory.buffer, marker, 48)) : "",
      });
    }
  }
  frames += 1;
  return text.join(" ");
}

// Exercise navigation through actual Clay hit testing, using text bounds from
// the rendered commands instead of duplicating element IDs or layout rules.
function clickText(width, label, predicate = () => true) {
  render(width);
  const grouped = new Map();
  for (const run of textRuns) {
    const group = grouped.get(run.sourceAddress);
    if (group) group.value += ` ${run.value}`;
    else grouped.set(run.sourceAddress, { ...run });
  }
  const target = [...grouped.values()].find(run => run.value === label && predicate(run));
  assert(target, `Could not find clickable text ${label}`);
  const point = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  instance.exports.glo_manual_clear_scroll_request(); // The browser consumes this after every render.
  render(width, { ...point, down: 1 });
  return render(width, point);
}

function moduleIndex(name) {
  const index = referenceIndex.modules.findIndex(module => module[0] === name);
  assert(index >= 0, `Missing reference module ${name}`);
  return index;
}

const metaModule = moduleIndex("Meta/Utilities");
const typeQuery = referenceIndex.symbols.find(symbol => symbol[4] === metaModule && symbol[0] === "type_of");
assert(typeQuery, "Missing free type_of function in the reference");
assert.equal(typeQuery[5], "function");
assert.equal(typeQuery[1], 'type_of :: (val: $T) -> type #magic "type_of"');
assert(!referenceIndex.symbols.some(symbol => symbol[0].endsWith(".type_of")),
  "Removed type_of receiver method remains in the reference");

moduleIndex("Strings");
const stringMemory = moduleIndex("Strings/Memory");
// The owners of text are Prelude types; the views have no `free`.
const stringOwners = moduleIndex("Prelude/String");
for (const name of ["String", "CString", "String16", "CString16", "String.adopt", "String.reset"])
  assert(referenceIndex.symbols.some(symbol => symbol[4] === stringOwners && symbol[0] === name),
    `Missing string owner ${name} from Prelude/String`);
const stringClone = referenceIndex.symbols.find(symbol => symbol[4] === stringMemory && symbol[0] === "str.clone");
assert(stringClone?.[1].endsWith("-> String"), "str.clone must return an owner");
assert(referenceIndex.symbols.some(symbol => symbol[4] === stringMemory && symbol[0] === "String.into_temporary"),
  "Missing arena ownership transfer from Strings/Memory");
for (const name of ["str.free", "str.into_temporary", "leak"])
  assert(!referenceIndex.symbols.some(symbol => symbol[0] === name), `Removed API ${name} remains in the reference`);
for (const name of ["Build_Profile.create", "Build_Profile.set_options", "compile_file", "String_Builder.new", "String_Builder.writef",
  "Path.from_string", "matrix_array_type", "matrix_from_array", "matrix_to_array"])
  assert(referenceIndex.symbols.some(symbol => symbol[0] === name), `Missing current API ${name}`);
for (const location of ["home", "cache", "config", "config_local", "data", "data_local",
  "executable", "preference", "runtime", "state", "audio", "desktop", "document",
  "download", "font", "picture", "public", "template", "video"]) {
  assert(referenceIndex.symbols.some(symbol => symbol[0] === `get_${location}_dir`),
    `Missing directory query get_${location}_dir`);
  assert(!referenceIndex.symbols.some(symbol => symbol[0] === `${location}_dir`),
    `Obsolete directory query ${location}_dir`);
}
for (const name of ["Workspace.create", "Workspace.create_workspace", "set_build_options_dc", "add_build_file", "String_Builder.source_new", "Path.path_from_string",
  "Compiler_Borrow_Check"])
  assert(!referenceIndex.symbols.some(symbol => symbol[0] === name), `Obsolete API ${name}`);

// Every file is a module: Process/Command re-exports the modules that define
// the command API, and each declaration is documented where it is defined.
moduleIndex("Process/Command");
for (const [name, module] of [["run_command", "Process/Run"], ["Command_Output", "Process/Run"],
  ["run_shell_command", "Process/Command/Core"]])
  assert(referenceIndex.symbols.some(symbol => symbol[4] === moduleIndex(module) && symbol[0] === name),
    `${name} must be documented in ${module}`);
const compilerModule = moduleIndex("Compiler");
assert(referenceIndex.symbols.some(symbol => symbol[4] === compilerModule && symbol[0] === "run_build_command"));
assert(!referenceIndex.symbols.some(symbol => symbol[4] === compilerModule && symbol[0] === "run_command"));
assert(!referenceIndex.symbols.some(symbol => symbol[0] === "run_command_line"));

const stringRepeat = referenceIndex.symbols.find(symbol =>
  symbol[4] === moduleIndex("Strings/Utf8") && symbol[0] === "str.repeat");
assert(stringRepeat, "Missing allocating string repetition from Strings/Utf8");
assert(stringRepeat[1].includes("allocator: Allocator = context.allocator"),
  "String repetition must expose its result allocator");
assert(!referenceIndex.symbols.some(symbol => ["str.cat", "string.cat", "string.repeat"].includes(symbol[0])),
  "Removed allocating-string methods remain in the reference");

function symbolIndex(module, name) {
  const index = referenceIndex.symbols.findIndex(symbol => symbol[4] === module && symbol[0] === name);
  assert(index >= 0, `Missing reference symbol ${name}`);
  return index;
}

function openSymbolSearch(width, module, name) {
  const view = memoryView();
  view.setInt32(host.searchBridgeAddress, 2, true);
  view.setInt32(host.searchBridgeAddress + 4, symbolIndex(module, name), true);
  instance.exports.glo_manual_set_search_results(host.searchBridgeAddress, 1);
  instance.exports.glo_manual_set_view(2);
  return clickText(width, name, run => run.fontSize === 18);
}

for (const width of [390, 1280]) {
  instance.exports.glo_manual_select_section(-1);
  assert.equal(instance.exports.glo_manual_get_section(), -1);
  let indexText = render(width);
  assert(indexText.includes("Language manual") && indexText.includes("Chapters"), "Language manual index is missing");
  const lastChapter = referenceIndex.manual.length - 1;
  assert(indexText.includes(referenceIndex.manual[lastChapter][0]), "Manual index omitted the final chapter");
  // Chapter indexes are the routes and the reading order: the index page
  // lists them in that order.
  const readingOrder = [116, 117, 118].map(index => indexText.indexOf(referenceIndex.manual[index][0]));
  assert(readingOrder.every(at => at >= 0) && readingOrder[0] < readingOrder[1] && readingOrder[1] < readingOrder[2],
    "Manual index should list chapters 116, 117 and 118 in order");
  clickText(width, referenceIndex.manual[0][0]);
  assert.equal(instance.exports.glo_manual_get_section(), 0, "Manual index did not open its chapter");
  instance.exports.glo_manual_set_view(0);
  assert.equal(instance.exports.glo_manual_get_section(), -1, "Manual navigation should return to its index");
  instance.exports.glo_manual_select_module(-1);
  render(width);
  const lastModule = referenceIndex.modules.length - 1;
  clickText(width, referenceIndex.modules[lastModule][0]);
  assert.equal(instance.exports.glo_manual_get_module(), lastModule, "Library index omitted modules beyond the old page limit");
  instance.exports.glo_manual_select_section(116);
  clickText(width, "Next chapter \u2192");
  assert.equal(instance.exports.glo_manual_get_section(), 117, "The pager should go from chapter 116 to 117");
  clickText(width, "Next chapter \u2192");
  assert.equal(instance.exports.glo_manual_get_section(), 118, "The pager should go from chapter 117 to 118");
  clickText(width, "\u2190 Previous chapter");
  assert.equal(instance.exports.glo_manual_get_section(), 117, "The pager should go back from chapter 118 to 117");
  instance.exports.glo_manual_select_section(lastChapter);
  clickText(width, "Next chapter \u2192");
  assert.equal(instance.exports.glo_manual_get_section(), lastChapter, "The last chapter in reading order has no next chapter");
  for (let index = 0; index < referenceIndex.manual.length; index += 1) {
    instance.exports.glo_manual_select_section(index);
    assert.equal(instance.exports.glo_manual_get_section(), index);
    const text = render(width);
    assert(text.length > 0, `Empty chapter ${index} at ${width}px`);
    assert(!text.includes(".type_of()"), `Removed type_of method in chapter ${index}`);
    assert(!text.includes('#magic "str_concat"'), `Removed string intrinsic in chapter ${index}`);
    for (const removed of ["#on_drop_error", "ManuallyDrop", "--borrow-check", "#load ", "#public(unit)"])
      assert(!text.includes(removed), `Removed language feature ${removed} in chapter ${index}`);
    if (index === 0) assert(text.includes("main") && text.includes("print"), "The tutorial's first chapter is stale");
    if (index === 22) assert(text.includes("#module_params"), "Module parameters are missing");
    if (index === 23) assert(text.includes("#enable(public, unit)") && text.includes("#enable(public, to("), "Visibility chapter is stale");
    if (index === 99) assert(text.includes("GLOSSO_COMPTIME_STEP_LIMIT"), "Compile-time execution budget is missing");
    if (index === 34) assert(text.includes("cstr") && text.includes("str16"), "String chapter is stale");
    if (index === 43) assert(text.includes("null"), "Optional chapter is stale");
    if (index === 44) assert(text.includes("*const T"), "Pointer chapter is stale");
    if (index === 60) assert(text.includes("#lazy"), "Lazy parameters are missing");
    if (index === 65) assert(text.includes("#self") && text.includes("#Self_Type"), "Receiver-method chapter is stale");
    if (index === 85) assert(text.includes("writef"), "Formatting chapter is stale");
    if (index === 91) assert(text.includes("Freeable") && text.includes("value_take"), "Ownership chapter is stale");
    if (index === 99) assert(text.includes("#comptime"), "Compile-time chapter is stale");
    if (index === 111) assert(text.includes("inout(.Register)") && text.includes(".att_syntax"), "Inline assembly example is missing");
    if (index === 112) assert(text.includes("--emit-gloqbe") && text.includes("glosso ar"), "C compiler and archiver examples are missing");
  }
  for (let index = -1; index < referenceIndex.modules.length; index += 1) {
    instance.exports.glo_manual_select_module(index);
    assert.equal(instance.exports.glo_manual_get_module(), index);
    const text = render(width);
    if (index >= 0 && referenceIndex.modules[index][0] === "File_System/File") {
      assert(textRuns.some(run => run.value === "read_file" && run.marker.startsWith("item:")));
      assert(!text.includes("RETURN TYPE"), "Module index still contains full documentation cards");
    }
  }
  // Each item now has its own page, so exercise every documentation body,
  // including all receiver and typeclass method targets at both widths.
  for (let index = 0; index < referenceIndex.symbols.length; index += 1) {
    instance.exports.glo_manual_select_symbol(index);
    render(width);
    assert.equal(instance.exports.glo_manual_get_symbol(), index);
    assert(textRuns.some(run => run.marker.startsWith("page-title")), `Missing item page ${index}`);
    if (referenceIndex.symbols[index][5] === "method") {
      assert(textRuns.some(run => run.anchor), `Missing method anchor ${index}: ${referenceIndex.symbols[index][0]}`);
      assert.equal(instance.exports.glo_manual_get_scroll_request(), 2, "A new route lost its scroll request before rendering");
    }
    instance.exports.glo_manual_clear_scroll_request();
  }
  const view = memoryView();
  view.setInt32(host.searchBridgeAddress, 0, true);
  view.setInt32(host.searchBridgeAddress + 4, 0, true);
  instance.exports.glo_manual_set_search_results(host.searchBridgeAddress, 1);
  instance.exports.glo_manual_set_view(2);
  assert(render(width).includes("Hello, Glosso"), "Search result bridge failed");

  // Module indexes show linked items, with no declaration/method tabs or pagination.
  const arrayModule = moduleIndex("Prelude/Array");
  instance.exports.glo_manual_select_module(arrayModule);
  let text = render(width);
  assert(textRuns.some(run => run.value === "[..]$T" && run.marker.startsWith("item:")));
  assert(!textRuns.some(run => ["Declarations", "Methods", "Next page"].includes(run.value)));
  text = clickText(width, "▾ Types");
  assert(!textRuns.some(run => run.value === "[..]$T"));
  assert.equal(instance.exports.glo_manual_get_scroll_request(), 0, "Folding should keep the reading position");
  text = clickText(width, "▸ Types");
  text = clickText(width, "[..]$T");
  assert(instance.exports.glo_manual_get_type() >= 0, "Receiver link did not open its type page");
  assert(textRuns.some(run => run.value === "[..]$T.push"));
  assert(!text.includes("RETURN TYPE"), "Method bodies should initially fold");
  text = clickText(width, "▾ Methods and associated functions");
  assert(!textRuns.some(run => run.value === "[..]$T.push"));
  text = clickText(width, "▸ Methods and associated functions");
  assert(textRuns.some(run => run.value === "[..]$T.push"));
  text = clickText(width, "▸ Documentation");
  assert(text.includes("RETURN TYPE"), "Method body did not expand");
  text = clickText(width, "▾ Documentation");
  assert(!text.includes("RETURN TYPE"), "Method body did not collapse");

  // Free functions open dedicated documents. A cross-module type link collects
  // its receiver methods and constructors on the same documentation page.
  const fileModule = moduleIndex("File_System/File");
  instance.exports.glo_manual_select_module(fileModule);
  text = clickText(width, "read_file");
  assert.equal(instance.exports.glo_manual_get_symbol(), symbolIndex(fileModule, "read_file"));
  assert(text.includes("RETURN TYPE"));
  assert(!textRuns.some(run => run.value === "write_file"));
  instance.exports.glo_manual_select_module(fileModule);
  text = clickText(width, "File");
  assert.equal(instance.exports.glo_manual_get_symbol(), symbolIndex(moduleIndex("File_System/Types"), "File"));
  assert(textRuns.some(run => run.value === "File.open" && run.marker.startsWith("item:")));
  assert(textRuns.some(run => run.value === "File.read"));
  text = clickText(width, "▾ Description");
  assert(textRuns.some(run => run.value === "Fields"), "Description folding hid a different section");
  assert(!text.includes("An open file handle."));
  text = openSymbolSearch(width, fileModule, "File.open");
  assert(textRuns.some(run => run.value === "File" && run.fontSize === 26));
  assert(textRuns.some(run => run.value === "File.open" && run.anchor));
  assert(text.includes("RETURN TYPE"));

  // The entire module index is present, including items beyond the old page
  // limit. Class operations stay on the class's page.
  const math = moduleIndex("Math/Core");
  instance.exports.glo_manual_select_module(math);
  text = render(width);
  const mathNames = referenceIndex.symbols.filter(symbol => symbol[4] === math && symbol[5] !== "method").map(symbol => symbol[0]);
  for (const name of mathNames) assert(textRuns.some(run => run.value === name && run.marker.startsWith("item:")), `Missing linked item ${name}`);
  assert(!textRuns.some(run => run.value === "sin"));
  assert(!text.includes("Next page"));
  text = clickText(width, "Floating");
  assert(textRuns.some(run => run.value === "sin"));
  assert(text.includes("Implementations"));

  text = openSymbolSearch(width, stringMemory, "str.clone");
  assert.equal(instance.exports.glo_manual_get_module(), stringMemory);
  assert(textRuns.some(run => run.value === "str.clone" && run.anchor));
  // An owner's page collects the methods other modules give it.
  text = openSymbolSearch(width, stringOwners, "String");
  for (const name of ["String.adopt", "String.reset", "String.clone", "String.into_temporary"])
    assert(textRuns.some(run => run.value === name), `The String page is missing ${name}`);

  // Late methods and class operations open directly, without page selection.
  const utf8 = moduleIndex("Strings/Utf8");
  text = openSymbolSearch(width, utf8, "u8.char_to_string");
  assert.equal(instance.exports.glo_manual_get_module(), utf8);
  assert(textRuns.some(run => run.value === "u8.char_to_string" && run.anchor));
  assert(text.includes("RETURN TYPE"));
  assert(!text.includes("Next page"));
  text = openSymbolSearch(width, math, "sin");
  assert.equal(instance.exports.glo_manual_get_module(), math);
  assert(textRuns.some(run => run.value === "Floating" && run.fontSize === 26));
  assert(textRuns.some(run => run.value === "sin" && run.anchor));

  // Run the actual browser router against the Wasm state. Refreshes and
  // history navigation use the same paths as native item links.
  const router = {
    instance, referenceIndex, location: { hash: `#/std/${fileModule}/item/${symbolIndex(fileModule, "File.open")}` },
    URLSearchParams, replaceBrowserRoute: false, pendingHeading: "", pointerDown: false,
    pendingRestore: undefined, resetArticleScroll: false, focusArticle: false,
    historySequence: 0, activeHistoryKey: "", appliedHash: "", historyScroll: new Map(),
    performance: { timeOrigin: 1 }, sourceDialog: { open: false },
    setSidebarOpen() {}, scheduleRender() {}, window: { scrollY: 0 }, searchInput: { value: "" },
    document: { body: { classList: { contains: () => false } } },
    history: {
      replaceState(state, _title, hash) {
        this.state = state;
        if (hash !== undefined) router.location.hash = hash;
      },
      pushState(state, title, hash) { this.replaceState(state, title, hash); },
    },
  };
  const routing = app.slice(app.indexOf("function applyHash("), app.indexOf("function updatePointer("));
  const routeFunction = app.slice(app.indexOf("function newHistoryEntry("), app.indexOf("function syncOutline("));
  runInNewContext(routeFunction + routing + "applyHash(); this.route = documentRoute();", router);
  assert.equal(router.route, router.location.hash);
  assert(render(width).includes("RETURN TYPE"));
  for (const suffix of ["", "/methods", "/declarations", "/item/999999", "/item/-1", "/item/1.5", "/item/0"]) {
    router.location.hash = `#/std/${fileModule}${suffix}`;
    runInNewContext("applyHash(); this.route = documentRoute();", router);
    assert.equal(router.route, `#/std/${fileModule}`, "Invalid or legacy item route did not fall back to the module");
    assert.equal(instance.exports.glo_manual_get_symbol(), -1);
  }
  for (const id of ["garbage", "-2", "0.5", "999999"]) {
    router.location.hash = `#/std/${id}`;
    runInNewContext("applyHash(); this.route = documentRoute();", router);
    assert.equal(router.route, "#/std");
  }
  const receiver = symbolIndex(arrayModule, "[..]$T.push");
  router.location.hash = `#/std/${arrayModule}/type/${receiver}`;
  runInNewContext("applyHash(); this.route = documentRoute();", router);
  assert.equal(router.route, router.location.hash);
  assert(render(width).includes("[..]$T.push"));
  const targetRoute = `#/std/${fileModule}/item/${symbolIndex(fileModule, "read_file")}`;
  router.event = {
    button: 0, defaultPrevented: false,
    target: { closest: () => ({ getAttribute: () => targetRoute, dataset: {} }) },
    preventDefault() { router.event.defaultPrevented = true; },
  };
  const clickRouting = app.slice(app.indexOf("function handleDocumentLink("), app.indexOf("function syncOutline("));
  runInNewContext(clickRouting + "handleDocumentLink(event);", router);
  assert.equal(instance.exports.glo_manual_get_symbol(), symbolIndex(fileModule, "read_file"),
    "A native click must update Wasm before the next pointer-up render");
  assert.equal(router.location.hash, targetRoute);
  router.event.defaultPrevented = false;
  router.event.ctrlKey = true;
  router.location.hash = "#/std";
  runInNewContext("handleDocumentLink(event);", router);
  assert.equal(router.location.hash, "#/std", "Modified clicks must retain native new-tab behavior");
  assert.equal(router.event.defaultPrevented, false);

}
console.log(`Manual smoke checks passed: ${referenceIndex.manual.length} chapters, ` +
  `${referenceIndex.modules.length} modules, ${referenceIndex.symbols.length} item pages, routing, folding and search, Tree-sitter, and ${frames} narrow/wide Wasm frames.`);
