# Glosso Manual

This is the English manual for the gloqbe-based compiler in `../glosso`. The tutorial starts with a runnable Glosso program and ends with a word-frequency counter. The reference covers language rules, memory and concurrency, compile-time programming, and the native toolchain. The standard-library pages are generated from the same checkout's `std/` sources.

The site renders with Glosso and Clay in freestanding WebAssembly. The language manual opens at `#/manual`. The standard library opens at `#/std`. Press `/` or Ctrl/Command+K to search chapters, declarations and function signatures.

## Build the site

Keep `glosso` and `glosso-manual` beside each other. The following commands run from the manual repository, using the compiler built in the sibling checkout. Its build instructions are in `../glosso/README.md`. Use the same version of the compiler and library for the outer build, nested compilations and reference extraction.

### Windows PowerShell

```powershell
$compiler = (Resolve-Path ../glosso/build/bin/glosso.exe).Path
$env:GLOSSO_STD = (Resolve-Path ../glosso/std).Path
& $compiler compile --cache-dir build/cache first.glo -- gen-reference $env:GLOSSO_STD
& $compiler compile --cache-dir build/cache first.glo -- build
```

### Linux shell

```sh
compiler=../glosso/build/bin/glosso
export GLOSSO_STD="$(cd ../glosso/std && pwd)"
"$compiler" compile --cache-dir build/cache first.glo -- gen-reference "$GLOSSO_STD"
"$compiler" compile --cache-dir build/cache first.glo -- build
```

`gen-reference` reads public library declarations and documentation, builds the manual search entries from the chapter sources, and writes `reference-index.js` and the ignored `src/generated/std_reference.glo`. Run it before a first build and after editing chapters or changing the library checkout.

`build` compiles `main.glo` for `wasm32-freestanding`. During compilation, `src/clay_bindings.glo` builds the pinned Clay header into a C archive with Glosso's C compiler and inserts target-specific Bindgen declarations. The Wasm linker exports the browser interface. The driver stages the Wasm, JavaScript, HTML and syntax-highlighting assets in `dist/`.

Serve the result over HTTP and open [the manual](http://localhost:8000/#/manual).

```sh
python -m http.server 8000 --bind 127.0.0.1 -d dist
```

GitHub Pages deploys the committed `dist/` directory. Rebuilding the local site updates the deployable files without publishing them.

## Read the toolchain chapters

| Chapter | What you can do with it |
| --- | --- |
| Using a C Library | Build a native C archive from a Glosso program and call its functions. |
| Compiler Options and Output Kinds | Select an executable, object, archive, shared library or textual IL dump. |
| Inside a Build: Stages and Caches | Follow code through gloqbe, the assembler and the target linker, and inspect intermediate output. |
| C Types, Callbacks, and Bindgen | Map headers to declarations and pass a Glosso callback through the C ABI. |
| Inline Assembly, Object Files, and Intrinsics | Bind Glosso values in `#asm`, assemble a standalone source file and link it to C. |
| Target Triples and Cross Builds | Choose an ABI and inspect a COFF, ELF or Wasm object. |
| Freestanding and WebAssembly Programs | Run a WASI command or instantiate a freestanding module in JavaScript. |
| Android Apps | Build and sign an APK without the Android SDK, install it with `adb`, and handle the app's window and input events. |
| Compiling C and Building Archives | Preprocess, compile and link C with `glosso cc`, inspect an archive and compile Windows resources. |

## Edit the manual

The 99 chapter titles and their stable route indexes live in `src/section_catalog.glo`. The corresponding `render_section_N` procedures are grouped in `src/sections_*.glo`. Keep those names and the numbers used in `app.js` in sync when adding or moving chapters. A new chapter takes the next free index, so existing routes keep working; `section_at` and `section_position` in the same file place it in the reading order that the index page and the previous/next buttons follow, and `manualSidebarGroups` in `app.js` places it in the sidebar. Primitive-type links use the titles in `reference-links.js`.

Use the existing Clay primitives for paragraphs, subheadings, notes, tables and code blocks. Backticks mark inline code. Chapter code is written as a Glosso multiline string. Give a multi-file example a first-line filename such as `// geometry.glo` or `// sample.h`. Put expected stdout in the following `text` block. Mark an intentional nonzero exit with a line such as `// Exit: 2` in the example. A transcript starting with `$ ` can show shell commands and output together.

The library extractor reads `//!` module introductions and `///` declaration comments. It collects public items, including inherent methods, along with signatures, ownership documentation, typeclass instances and source locations. Where an upstream comment still describes the previous backend, the extractor updates its wording for this compiler. The browser and Wasm renderer use data from the same generation pass.

`src/manual_ui.glo`, `src/reference_ui.glo`, `index.html` and `app.js` implement rendering, navigation, search and the light/dark themes. The Tree-sitter grammar and query assets have their own [rebuild instructions](tree-sitter/README.md).

## Verify a rebuild

Use Node.js 22 or newer. Pass the path to the sibling compiler explicitly for the example and language checks. In PowerShell, use `$compiler` in place of `"$compiler"` from the shell examples below.

```sh
node scripts/test-examples.mjs "$compiler"
node scripts/test-language.mjs "$compiler"
node scripts/test-toolchain.mjs "$compiler"
node scripts/test-reference.mjs
node scripts/test-reference-links.mjs
node scripts/test-manual.mjs
```

- `test-examples` compiles chapter examples, runs programs and compares documented output. Pass chapter indexes after the compiler path to check a subset. Platform markers and the explicit excerpts in `scripts/tests/manual-fragments.txt` describe the exclusions.
- `test-language` exercises language rules and diagnostics against the selected compiler.
- `test-toolchain` builds the documented mixed-language and assembly examples, checks cross-target object formats and runs the freestanding Wasm example in Node.
- `test-reference` checks the extractor on small public/private declaration fixtures. `test-reference-links` checks link resolution.
- `test-manual` verifies staged assets and renders all chapters, modules and item pages at narrow and wide widths with the actual Wasm module. It also exercises routing, folding, search and syntax highlighting.
- For browser input and history tests, serve `dist/`, start Chromium with remote debugging enabled, then run `node scripts/test-browser-navigation.mjs`. Its two optional arguments are the site URL and DevTools URL.
