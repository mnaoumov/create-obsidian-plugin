# The template presets: `framework`, `all-in-one`, `demo`, and the samples they share

## Three preset partials: `framework`, `all-in-one`, `demo`

`all-in-one` and `demo` both build on `@mnaoumov/obsidian-lib` and the two toolkits, so they both contribute the **`framework`** partial for what they share (the `scripts/`, `tsconfig.json`, the styles, the framework components and views, the README preset section).

`docs-showcase` takes the `all-in-one` partial whole, because it is that project plus `src/docs/`. See [docs-showcase.md](docs-showcase.md).

They must NOT share a partial for anything either one overrides. A registered file with no `.ejs` on disk is composed by concatenating EVERY matching partial, so a file with both an `_all-in-one` and a `_demo` whole-file partial would be emitted twice over — which is exactly what happened while `Demo.configure` also added `all-in-one`. `src/plugin.ts_all-in-one*` and the three `plugin-settings*_all-in-one` files therefore stay keyed on `all-in-one`, which only that preset carries.

## The `all-in-one` preset

The preset's label is **All-in-one Framework** and its value `all-in-one`. The hint leads with `obsidian-lib`'s helper library, not with modularity: the owner dropped modularity from the description as not what matters.

## The demo preset forces a second answer — except where the project can only hold one

`DEMO_OVERRIDES` (`src/templates.ts`) is what makes the demo vault show every feature: where the chosen
answer differs from the demo value, the demo value is configured *as well*. It works because almost
everything a feature contributes is additive — another partial, another package, another sample file.

The exception is a setting that is a property of the *project* rather than of a file, and the JSX runtime
is the one such setting today. `jsx` / `jsxImportSource` are compiler options, global twice over: once in
`tsconfig.json`, once more in whichever bundler config was chosen (`build.ts@bundler_esbuild@options_*`
writes them directly, `rollup.config.ts@post-plugin_*` a whole `babel({...})` block, `vite.config.ts` a
plugin). A per-file `/** @jsxImportSource */` pragma does not rescue it, because the bundler half is
global by construction. So a generated project demonstrates exactly ONE JSX runtime.

`FeatureOption.jsxImportSource` records which options claim one — `react`, `preact`, `solid` — and
`buildTemplate` skips a demo override that claims a different one from the chosen answer. **The explicit
answer wins**, which is the same call the demo + `biome` linter case makes: that override is `exclusive`, so
`eslint` is forced in only when no linter was answered, because `npm run lint` runs one tool. `svelte` and `vue` compile their
own single-file components and `lit` uses tagged templates, so none of them claims a runtime and all three
stay forced beside anything. Note this changes nothing a user can reach: `src/prompts/prompts.ts` skips the
`uiFramework` question for `preset: demo` and pins it to `none`, so the demo vault still gets `react`,
`svelte` and `vue`. It is `buildTemplate` that had to stop emitting a project that cannot compile.

**`buildTemplate` and `copyTemplates` now pin demo the same way the prompt does** (`pinPresetAnswers`):
`bundler: esbuild` and `uiFramework: none`, whatever they were given. `obsidian-dev-toolkit`'s adapters take ONE
`framework`, and only its `esbuild` builder compiles demo's three together: `Svelte` and the JSX from the tsconfig
unasked, and `Vue` through `framework: 'vue'` (`TemplateBuilder.buildOptions` passes the framework that needs the
option). So the machinery above no longer fires for demo. It stays, because it is what would decide the project's one runtime
if the pin were ever lifted. The tiers render demo with every bundler answer, and each of those is now an `esbuild` project.

## The sample code block language is built from the plugin's name

A code block language is global to the vault, and Obsidian throws on a second processor for one, so a fixed name in the templates makes any two generated plugins clash. `demo` registers `<plugin name in kebab-case>-code-block`, from `getSampleCodeBlockLanguage` (`src/answers/answers.ts`), and both runners' `plugin.test.ts` read the same value. It is the name and not the id, and a capital inside a word starts no new word (`CodeScript Toolkit` gives `codescript-toolkit-code-block`). A template that registers another language starts it the same way.

## A sample notice goes through the notice component on the framework presets

`obsidian-dev-toolkit/no-raw-notice` fails `new Notice()`, and a red `lint` also fails the generated pre-commit hook. So a framework template shows a notice with `this.pluginNoticeComponent.showNotice()`, and a class of its own (a modal, the settings tab, the settings component) takes `pluginNoticeComponent` in its constructor params. The one exception is `demo`'s unload notice, which calls `showAutoHideNotice()`: the component unloads with the plugin and hides its notices.

A module `standalone` shares (`src/wasm/sample-command.ts`, `src/styles/sample-css-module-command.ts`) can import neither, so it takes a small `NoticeComponent` interface as a parameter. The framework presets pass `this.pluginNoticeComponent`, and `standalone` passes an object around `new Notice()`. Pass the component itself and never an arrow around it on a framework preset: `src/plugin.test.ts` does not run these commands, so the arrow would drop `test:coverage` below 100%. `src/docs/` is not linted by the rule, and neither are tests.

## The community commands come with the issue forms, on the framework presets

`obsidian-lib`'s `PluginBase` registers `Report a bug`, `Request a feature` and `Start a discussion` once the plugin overrides `getGitHubRepo()`, so the generated plugin names its repository exactly when `gitHubIssueTemplates: bug-and-feature` emits the forms. `BugAndFeature.configure` adds the `has-community-commands` partial on a framework preset, and that one partial drives all three pieces: the `getGitHubRepo()` override in `plugin.ts`, the README sentences naming the commands between the two filing paragraphs (the real plugins' wording), and a `src/plugin.test.ts` case that runs the plugin's `onload` against `obsidian-test-mocks` and reads the mock plugin's `commands__`. That case uses no `vi` / `jest` API, so it is the same under both runners. Never register one of the three handlers by hand beside the override: the command id would be registered twice. A new repository has Discussions off, and the generator cannot see that, so the template comment and the docs say to turn them on or override `hasDiscussions()`. Both `plugin.ts` templates also pass `commandHandlerComponent` to `PluginSettingsTabComponent`, with or without the forms, because the settings tab offers the hide switches only then. `standalone` has no `obsidian-lib`, so it gets none of it.

The feature-request form's optional **Plugin version** input carries id `plugin-version`, matching `obsidian-lib`'s `FeatureRequestIssueFormFieldId.PluginVersion`. Its `OpenFeatureRequestCommandHandler` prefills only that version; environment fields stay exclusive to the bug form. `src/templates.test.ts` asserts this contract on the rendered form.

The screenshot-capture harness, its images and the desktop / Android integration suites are left out
on purpose, for the reason `test:integration` already declines to run those projects: they need a
provisioned Obsidian or emulator, so a fresh project would ship tests nothing can run.
`plugin-drift-baseline.json` records that per entry.
