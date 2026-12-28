# Templates that are not text, and the choice of engine

## One template is not EJS: an ASSET is copied byte for byte

`templates/default` is text with exactly one exception, and the exception is declared rather than
sniffed. `ASSET_EXTENSIONS` (`src/templates.ts`) lists the extensions whose template has **no `.ejs`
suffix** and is the emitted file verbatim; `.wasm` is the only member, for the sample `WebAssembly` module
the `wasm` answer ships. `copyTemplates` reads, hashes and writes those as a `Buffer` and skips `EJS`
entirely — the previous `readFileSync(path, 'utf-8')` would decode a binary and write it back destroyed.

Three other places had to learn about it, and each would otherwise have failed silently:

- **The plan tier.** `loadTemplateInventory` skips everything without `.ejs`, so a registered `.wasm`
  looked like a file with neither its own template nor any partial — `empty-emitted-file` on every case
  that registers it. It now collects `assetTemplates`, and carries the mirror check, `orphan-asset`: an
  asset no case registers is a binary in the tree that no generated project ever receives.
- **The render tier.** `checkFile` reads every emitted file as UTF-8, and a `.wasm` would pass its three
  text checks *by accident* — not empty, no `<%`, no `[object Object]`. Assets go to `checkAsset`
  instead, which runs `WebAssembly.validate` over the bytes (Node has one built in, so this costs no
  dependency) and reports `invalid-wasm`. That is the positive check the copy path exists to earn.
- **`.gitattributes`, in both repos.** `* text=auto eol=lf` leaves a binary to `git`'s NUL-byte heuristic.
  It would very probably spare 39 bytes full of NULs — but "probably" is the wrong guarantee for a file
  a line-ending conversion silently destroys, so `*.wasm binary` is explicit in this repo and in what the
  generator emits.

A second asset kind is a matter of adding the extension to that set. A second *shape* of template is not:
anything that needs rendering is `EJS`.

## Template engine: EJS

Researched all major `create-*` packages. Only create-vue and create-nuxt-app use a template engine (both `EJS`). The rest use plain file copying. `EJS` is the only engine used in practice by major scaffolding tools.
