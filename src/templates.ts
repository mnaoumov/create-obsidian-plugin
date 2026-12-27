import { log } from '@clack/prompts';
import ejs from 'ejs';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import {
  dirname,
  extname,
  join
} from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  Answers,
  GeneratorConfig
} from './answers/answers.ts';
import type { FeatureOption } from './feature-option.ts';
import type { Overlay } from './overlay.ts';
import type { ProjectFormatter } from './project-formatter.ts';
import type {
  BuildOption,
  CoverageExclude
} from './template-builder.ts';

import {
  CONFIG_FILE_NAME,
  getPluginShortName,
  getSampleCodeBlockLanguage
} from './answers/answers.ts';
import { readDocsShowcaseFiles } from './docs-showcase/docs-showcase-files.ts';
import { resolveFeature } from './feature-option.ts';
import { API_SUBSET_OPTIONS } from './features/api-subset/index.ts';
import { BUNDLER_OPTIONS } from './features/bundler/index.ts';
import { COMMIT_LINTING_OPTIONS } from './features/commit-linting/index.ts';
import { COVERAGE_BADGE_OPTIONS } from './features/coverage-badge/index.ts';
import { E2E_TEST_RUNNER_OPTIONS } from './features/e2e-test-runner/index.ts';
import { EDITOR_EXTENSIONS_OPTIONS } from './features/editor-extensions/index.ts';
import { FORMATTER_OPTIONS } from './features/formatter/index.ts';
import {
  FUNDING_PLATFORM_OPTIONS,
  resolveFunding
} from './features/funding-platform/index.ts';
import { addStagedFilesHook } from './features/git-hooks.ts';
import { GITHUB_ACTIONS_OPTIONS } from './features/git-hub-actions/index.ts';
import { shipsCiWorkflow } from './features/git-hub-actions/ships-ci-workflow.ts';
import { GITHUB_ISSUE_TEMPLATES_OPTIONS } from './features/git-hub-issue-templates/index.ts';
import { HOT_RELOAD_OPTIONS } from './features/hot-reload/index.ts';
import { INTERNATIONALIZATION_OPTIONS } from './features/internationalization/index.ts';
import { LINTER_OPTIONS } from './features/linter/index.ts';
import { MARKDOWN_LINTER_OPTIONS } from './features/markdown-linter/index.ts';
import { PACKAGE_MANAGER_OPTIONS } from './features/package-manager/index.ts';
import { PLATFORM_SUPPORT_OPTIONS } from './features/platform-support/index.ts';
import { DOCS_SHOWCASE_PRESET } from './features/preset/docs-showcase.ts';
import { PRESET_OPTIONS } from './features/preset/index.ts';
import { isFrameworkPreset } from './features/preset/is-framework-preset.ts';
import { SPELL_CHECKER_OPTIONS } from './features/spell-checker/index.ts';
import { STYLING_OPTIONS } from './features/styling/index.ts';
import { TEST_RUNNER_OPTIONS } from './features/test-runner/index.ts';
import { UI_FRAMEWORK_OPTIONS } from './features/ui-framework/index.ts';
import { WASM_SUPPORT_OPTIONS } from './features/wasm-support/index.ts';
import {
  PARTIAL_NAME_PATTERN,
  TemplateBuilder
} from './template-builder.ts';
import { indexTemplateDirectory } from './template-index.ts';
import {
  buildDependencyCheckExceptionsJson,
  buildOverrides,
  buildPinnedVersionsJson,
  buildPnpmOverrides,
  buildResolutions,
  FALLBACK_MIN_APP_VERSION,
  PINNED_VERSIONS
} from './versions.ts';

/**
 * Extensions whose template is copied verbatim rather than rendered -- the second kind of template.
 *
 * `templates/default` is otherwise all EJS text, and `copyTemplates` read every file as UTF-8 and put it
 * through EJS. That is exactly right for text and destroys a binary: the `wasm` answer needs a real
 * WebAssembly module, and a `.wasm` decoded as UTF-8 and written back is no longer a module. So an asset
 * is read as bytes, hashed as bytes and written as bytes, with no EJS anywhere near it.
 *
 * A SET rather than an `instanceof Buffer` sniff, because the two kinds have to be distinguishable by
 * looking at the tree: a declared list is what lets the plan tier know a registered path with no `.ejs`
 * is satisfied by an asset rather than unresolvable, and what lets the render tier check the emitted
 * bytes are a valid module instead of parsing them as text.
 */
export const ASSET_EXTENSIONS: ReadonlySet<string> = new Set(['.wasm']);

/**
 * One file the generator writes: its path in the project, and its content.
 */
export interface GeneratedFile {
  /**
   * Text is written as UTF-8; a `Buffer` is compared and written byte for byte.
   */
  readonly content: Buffer | string;
  readonly destinationPath: string;
}

const JSON_INDENT_SPACES = 2;

// Only reached when generation runs without a resolution pass -- rendering tests, and `latest` is what the
// Generator emitted for everything before the pin table existed.
const UNRESOLVED_VERSION = 'latest';

const TOOLKIT_PACKAGE_NAME = '@mnaoumov/obsidian-dev-toolkit';

// The release the emitted CI, release and attest callers pin when the toolkit version is not known, which is a
// Generation with no resolution pass (offline, or a rendering test). It is the first release of the toolkit major that
// Generated projects install, so a fresh offline project starts on it; `check-plugin` reports a pin that differs
// From the installed toolkit (from 13.1.0), and `update-workflow-pins` moves it.
const FALLBACK_TOOLKIT_WORKFLOW_REF = '15.1.0';

// An exact, `^` or `~` spec, the forms obsidian-dev-toolkit's `check-plugin` reads the installed version from.
const TOOLKIT_SPEC_VERSION_REGEX = /^[\^~]?(?<version>\d+\.\d+\.\d+(?:-[\w.]+)?)$/;

/**
 * The release of obsidian-dev-toolkit's reusable workflows that the emitted CI, release and attest callers pin: the
 * version the emitted `package.json` asks for, so the pins and the installed toolkit agree, which is what the toolkit's
 * `check-plugin` (`workflow-pin-version-mismatch`) requires. A fixed pin went stale: the scaffold stayed on 3.0.0 while
 * the release workflow changed under every later toolkit release.
 *
 * @param toolkitSpec - The version spec the emitted `package.json` gives `@mnaoumov/obsidian-dev-toolkit`.
 * @returns The release tag to pin.
 */
export function getToolkitWorkflowRef(toolkitSpec: string | undefined): string {
  return (toolkitSpec === undefined ? undefined : TOOLKIT_SPEC_VERSION_REGEX.exec(toolkitSpec)?.groups?.['version']) ?? FALLBACK_TOOLKIT_WORKFLOW_REF;
}

const BASE_TEMPLATE_FILES = [
  // Never empty: `tslib` and `typescript` below are false positives on every answer set.
  '.depcheckrc.json',
  '.editorconfig',
  '.env',
  // `.env` is git-ignored, so this is what tells a clone which keys exist. It never carries the answer's own path.
  '.env.example',
  '.gitattributes',
  '.gitignore',
  '.npmrc',
  // The same Node major as this repo's own `.nvmrc`. Every CI workflow reads it, the toolkit's reusable ones by
  // Default, and without it they fall back to the latest LTS, which is not the version the project is developed on.
  '.nvmrc',
  'CONTRIBUTING.md',
  'LICENSE',
  'README.md',
  'manifest.json',
  'package.json',
  'pinned-versions.json',
  // Emitted for every project, not only the pnpm answer, for the same reason `resolutions` is: which
  // Tool installs a checkout is not a property of the checkout. Without it `pnpm install` FAILS with
  // ERR_PNPM_IGNORED_BUILDS -- pnpm blocks dependency install scripts by default and, since 10, treats
  // That as an error rather than a warning.
  'pnpm-workspace.yaml',
  'src/main.ts',
  'src/plugin.ts',
  'tsconfig.json',
  'versions.json'
];

interface FeatureRegistry {
  readonly answerKey: keyof Answers;
  readonly options: readonly FeatureOption[];
}

interface RenderOptions {
  readonly indentLevel?: number;
  readonly section?: string;
}

const FEATURE_REGISTRIES: FeatureRegistry[] = [
  { answerKey: 'preset', options: PRESET_OPTIONS },
  { answerKey: 'bundler', options: BUNDLER_OPTIONS },
  { answerKey: 'uiFramework', options: UI_FRAMEWORK_OPTIONS },
  { answerKey: 'linter', options: LINTER_OPTIONS },
  { answerKey: 'formatter', options: FORMATTER_OPTIONS },
  { answerKey: 'spellChecker', options: SPELL_CHECKER_OPTIONS },
  { answerKey: 'markdownLinter', options: MARKDOWN_LINTER_OPTIONS },
  { answerKey: 'testRunner', options: TEST_RUNNER_OPTIONS },
  { answerKey: 'e2eTestRunner', options: E2E_TEST_RUNNER_OPTIONS },
  { answerKey: 'editorExtensions', options: EDITOR_EXTENSIONS_OPTIONS },
  { answerKey: 'styling', options: STYLING_OPTIONS },
  { answerKey: 'commitLinting', options: COMMIT_LINTING_OPTIONS },
  { answerKey: 'hotReload', options: HOT_RELOAD_OPTIONS },
  { answerKey: 'internationalization', options: INTERNATIONALIZATION_OPTIONS },
  { answerKey: 'gitHubActions', options: GITHUB_ACTIONS_OPTIONS },
  { answerKey: 'gitHubIssueTemplates', options: GITHUB_ISSUE_TEMPLATES_OPTIONS },
  { answerKey: 'fundingPlatform', options: FUNDING_PLATFORM_OPTIONS },
  { answerKey: 'coverageBadge', options: COVERAGE_BADGE_OPTIONS },
  { answerKey: 'wasmSupport', options: WASM_SUPPORT_OPTIONS },
  { answerKey: 'apiSubset', options: API_SUBSET_OPTIONS },
  // Both of these were missing, and a question absent from this list is a question the user is asked
  // And whose answer is then discarded. `platformSupport` was the live one: `manifest.json.ejs` calls
  // `render('platform')` and both partials sit on disk, but with nothing contributing `desktop-only` or
  // `desktop-and-mobile` the section rendered as nothing, so EVERY generated manifest shipped without
  // `isDesktopOnly` -- a required field. `packageManager` contributes no partial today and so changes
  // No output; it is registered anyway, because "every question is here" is the invariant that keeps
  // The next one from going the same way, and because a `X_npm.ejs` added later should just work.
  { answerKey: 'platformSupport', options: PLATFORM_SUPPORT_OPTIONS },
  { answerKey: 'packageManager', options: PACKAGE_MANAGER_OPTIONS }
];

interface DemoOverride {
  readonly answerKey: keyof Answers;
  readonly demoValue: string;
  /**
   * The question names the ONE tool a script runs, so the demo value is forced only when the answer was
   * `none`. `npm run lint` runs one linter: forcing eslint in beside `biome` composed both runners into
   * `scripts/lint.ts`, so the explicit answer wins, as it does for the JSX runtime.
   */
  readonly exclusive?: true;
  readonly options: readonly FeatureOption[];
}

const DEMO_OVERRIDES: DemoOverride[] = [
  { answerKey: 'uiFramework', demoValue: 'react', options: UI_FRAMEWORK_OPTIONS },
  { answerKey: 'uiFramework', demoValue: 'svelte', options: UI_FRAMEWORK_OPTIONS },
  { answerKey: 'uiFramework', demoValue: 'vue', options: UI_FRAMEWORK_OPTIONS },
  { answerKey: 'editorExtensions', demoValue: 'codemirror', options: EDITOR_EXTENSIONS_OPTIONS },
  { answerKey: 'linter', demoValue: 'eslint', exclusive: true, options: LINTER_OPTIONS },
  { answerKey: 'markdownLinter', demoValue: 'markdownlint', options: MARKDOWN_LINTER_OPTIONS },
  { answerKey: 'spellChecker', demoValue: 'cspell', options: SPELL_CHECKER_OPTIONS },
  { answerKey: 'styling', demoValue: 'scss', options: STYLING_OPTIONS }
];

/**
 * The answers `preset: demo` holds whatever was given, the same two the prompt pins for it and the CLI refuses beside
 * it: demo forces react, svelte and vue in together, and obsidian-dev-toolkit's esbuild builder is the one that compiles
 * that set, Svelte and the JSX unasked and Vue through its single `framework` option.
 */
const DEMO_PINNED_ANSWERS: Readonly<Partial<Answers>> = { bundler: 'esbuild', uiFramework: 'none' };

export function buildTemplate(givenAnswers: Answers, overlay: null | Overlay = null): TemplateBuilder {
  const answers = pinPresetAnswers(givenAnswers);
  const builder = new TemplateBuilder();

  builder
    .addFiles(BASE_TEMPLATE_FILES)
    .addPackage('@types/node')
    .addPackage('obsidian')
    .addPackage('tslib')
    .addDepcheckIgnore('tslib', 'never imported by name: `importHelpers: true` in `tsconfig.json` makes the compiled output import it.')
    .addPackage('typescript')
    .addDepcheckIgnore('typescript', 'the compiler `tsconfig.json` configures, reached by `tsc`, by the TypeScript step of the bundler and by the editor rather than by an import.')
    // The plugin's own name is a proper noun in its own UI, so `obsidianmd/ui/sentence-case` must not
    // Ask for `My awesome plugin`. Registered here rather than by a feature because every plugin has
    // One, whatever else it picks.
    .addSentenceCaseBrand(answers.pluginName)
    .addPartial('common');

  // The funding badge comes first on the line, then the release, the Obsidian downloads, the minimum Obsidian
  // Version and CI, then the coverage badge its own answer adds from the registry loop below -- the real plugins' order.
  const funding = resolveFunding(answers);
  if (funding) {
    builder
      .addFiles(['.github/FUNDING.yml'])
      .addBadge(funding.getBadge(answers))
      .addPartial('has-funding');
  }

  const repoSlug = `${answers.authorGitHubName}/obsidian-${answers.pluginId}`;
  const repoUrl = `https://github.com/${repoSlug}`;
  // `$['<id>'].downloads`, percent-encoded as shields.io's dynamic JSON badge takes it. A plugin id is kebab-case, so it
  // Needs no encoding of its own.
  const downloadsQuery = `%24%5B%27${answers.pluginId}%27%5D.downloads`;
  builder
    .addBadge(`[![GitHub release](https://img.shields.io/github/v/release/${repoSlug})](${repoUrl}/releases)`)
    .addBadge(
      `[![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=${downloadsQuery}&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/${answers.pluginId})`
    )
    .addBadge(
      `[![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/${repoSlug}?label=Obsidian)](${repoUrl}/blob/${answers.defaultBranch}/manifest.json)`
    );
  if (shipsCiWorkflow(answers.gitHubActions)) {
    builder.addBadge(
      `[![CI](https://img.shields.io/github/actions/workflow/status/${repoSlug}/ci.yml?branch=${answers.defaultBranch}&label=CI)](${repoUrl}/actions/workflows/ci.yml)`
    );
  }

  builder.addPartial(answers.obsidianConfigFolder ? 'has-vault-true' : 'has-vault-false');

  for (const registry of FEATURE_REGISTRIES) {
    const value = String(answers[registry.answerKey]);
    const option = resolveFeature(registry.options, value);
    option.configure(builder, answers);
    builder.addPartial(option.partialName);
  }

  if (answers.preset === 'demo') {
    for (const override of DEMO_OVERRIDES) {
      const chosenValue = String(answers[override.answerKey]);
      if (chosenValue === override.demoValue || (override.exclusive && chosenValue !== 'none')) {
        continue;
      }

      const option = resolveFeature(override.options, override.demoValue);
      if (conflictsOverJsxRuntime(resolveFeature(override.options, chosenValue), option)) {
        continue;
      }

      option.configure(builder, answers);
      builder.addPartial(option.partialName);
    }
  }

  // After the demo overrides, because they can register staged-files commands too. The pre-commit hook exists
  // Exactly when something registered a command for it -- whatever the commit-linting answer was. An overlay
  // Registers none, so this can come before it.
  if (builder.lintStagedPatterns.length > 0) {
    addStagedFilesHook(builder, answers.preset);
  }

  // After every answer and demo override, which are what register the options. A project with none calls the
  // Builders with no argument, as every real plugin does.
  if (isFrameworkPreset(answers.preset) && builder.buildOptions.length > 0) {
    builder.addFiles(['scripts/build-options.ts']);
  }

  // Last, so an overlay's partials render after the built-in ones at each seam and its badges follow the
  // Built-in badges on the README's badge line.
  if (overlay) {
    applyOverlay(builder, overlay);
  }

  return builder;
}

export function copyTemplates(
  givenAnswers: Answers,
  targetDirectory: string,
  currentVersion: string,
  existingConfig: GeneratorConfig | null,
  resolvedVersions: ReadonlyMap<string, string> = new Map(),
  minAppVersion: string = FALLBACK_MIN_APP_VERSION,
  overlay: null | Overlay = null,
  projectFormatter?: null | ProjectFormatter
): GeneratorConfig {
  const answers = pinPresetAnswers(givenAnswers);
  const templatesDirectory = join(getScriptDirectory(), '..', 'templates', 'default');

  /**
   * The one place a template path becomes a file: the overlay first, then `templates/default`. Every read
   * goes through it -- whole files, partials at any depth, and assets -- so an overlay overrides a partial
   * file exactly as it overrides a whole one.
   */
  const overlayIndex = overlay ? indexTemplateDirectory(overlay.directory) : null;
  const builtInIndex = getBuiltInTemplateIndex(templatesDirectory);
  function findTemplate(relativePath: string): null | string {
    const overlayPath = overlayIndex?.get(relativePath);
    if (overlay && overlayPath !== undefined) {
      return join(overlay.directory, overlayPath);
    }
    const builtInPath = builtInIndex.get(relativePath);
    return builtInPath === undefined ? null : join(templatesDirectory, builtInPath);
  }

  const builder = buildTemplate(answers, overlay);
  const templateFiles = builder.templateFiles;
  const partials = builder.partials;
  const dependencies = builder.dependencies;
  const hasBuildOptions = templateFiles.has('scripts/build-options.ts');

  let currentTemplatePath = '';
  let renderRoot = '';

  const emittedDependencies = dependencies.map((dependency) => ({
    packageName: dependency.packageName,
    version: dependency.version ?? resolvedVersions.get(dependency.packageName) ?? PINNED_VERSIONS[dependency.packageName]?.version ?? UNRESOLVED_VERSION
  }));

  const templateContext: Record<string, unknown> = {
    ...answers,
    ...getFundingTemplateContext(answers),
    _allowScripts: builder.allowScripts,
    _authorNameMarkdown: toMarkdownText(answers.authorName),
    _badges: builder.badges,
    _buildOptionsArgument: hasBuildOptions ? 'buildOptions' : '',
    _buildOptionsImport: hasBuildOptions ? '\nimport { buildOptions } from \'./build-options.ts\';\n' : '',
    _buildOptionsLiteral: toObjectLiteral(builder.buildOptions),
    _cspellIdentityWords: getCspellIdentityWords(answers),
    _defaultBranchYaml: toYamlFlowScalar(answers.defaultBranch),
    _depcheckIgnores: builder.depcheckIgnores,
    _dependencies: emittedDependencies,
    _dependencyCheckExceptionsJson: buildDependencyCheckExceptionsJson(dependencies, new Date()),
    // The README's `support` seam opens `## Support` in the funding partial, so the issue-filing partial
    // After it opens the section itself only when there is no funding.
    _hasFunding: partials.has('has-funding'),
    _jestCoveragePathIgnorePatterns: toJestCoveragePathIgnorePatterns(builder.coverageExcludes),
    _lintStagedPatterns: builder.lintStagedPatterns,
    _minAppVersion: minAppVersion,
    _overrides: Object.entries(buildOverrides(dependencies)).map(([packageName, spec]) => ({ packageName, spec })),
    _ownLinkPatterns: getOwnLinkPatterns(answers),
    _pinnedVersionsJson: buildPinnedVersionsJson(dependencies),
    _pluginDescriptionMarkdown: toMarkdownText(answers.pluginDescription),
    _pnpmOverrides: Object.entries(buildPnpmOverrides(dependencies)).map(([packageName, spec]) => ({ packageName, spec })),
    // The repository the README badges link, in `npm`'s form. `obsidian-dev-toolkit`'s `plugin-readme-shape` reads the
    // `<owner>/<repo>` slug from it, so `lint:md` cannot check the README without it.
    _repositoryUrl: `git+https://github.com/${answers.authorGitHubName}/obsidian-${answers.pluginId}.git`,
    _resolutions: Object.entries(buildResolutions(dependencies)).map(([packageName, spec]) => ({ packageName, spec })),
    _sampleCodeBlockLanguage: getSampleCodeBlockLanguage(answers),
    _scripts: builder.scripts,
    _sentenceCaseBrands: builder.sentenceCaseBrands,
    _toolkitWorkflowRef: getToolkitWorkflowRef(emittedDependencies.find((dependency) => dependency.packageName === TOOLKIT_PACKAGE_NAME)?.version),
    _tsconfigExtendsJson: toTsconfigExtendsJson(builder.tsconfigExtends),
    _vitestCoverageExcludePush: toVitestCoverageExcludePush(builder.coverageExcludes),
    pluginShortName: getPluginShortName(answers.pluginId),
    render(options?: RenderOptions | string): string {
      const { indentLevel, section } = typeof options === 'string'
        ? { indentLevel: 0, section: options }
        : { indentLevel: 0, section: undefined, ...options };
      const basePath = (renderRoot || currentTemplatePath).replace(/\.ejs$/, '');
      const previousTemplatePath = currentTemplatePath;
      const previousRenderRoot = renderRoot;
      let result = '';
      for (const partial of partials) {
        const partialPath = section
          ? `${basePath}@${section}_${partial}.ejs`
          : `${basePath}_${partial}.ejs`;
        const fullPath = findTemplate(partialPath);
        if (fullPath === null) {
          continue;
        }
        currentTemplatePath = partialPath;
        // Each first-level partial is the root its own nested sections resolve against, and a deeper one
        // Keeps its first-level ancestor's. Holding the loop's FIRST partial for every later one made a
        // Later partial's `render('<section>')` look under the wrong base and render nothing.
        renderRoot = previousRenderRoot || partialPath;
        // eslint-disable-next-line import-x/no-named-as-default-member -- This is the standard EJS API.
        let rendered = ejs.render(readFileSync(fullPath, 'utf-8'), templateContext);
        if (indentLevel > 0) {
          const indent = '  '.repeat(indentLevel);
          // Every non-empty line, including the first -- indenting only after each `\n` left the partial's
          // First line at column 0 and pushed the caller's next line out by one indent.
          rendered = rendered.replaceAll(/^.+$/gm, (line) => `${indent}${line}`);
        }
        result += rendered;
      }
      currentTemplatePath = previousTemplatePath;
      renderRoot = previousRenderRoot;
      return result;
    },
    /**
     * Sorts a block of `import` statements a template composed from partials, by the module each names.
     *
     * A section that contributes imports emits them in PARTIAL order, which is the order the answers were
     * registered in {@link FEATURE_REGISTRIES} -- and that has nothing to do with the order an
     * import-sorting lint rule wants. The toolkit presets now adopt obsidian-dev-toolkit's shared
     * ESLint config, which sorts imports as an ERROR, so `uiFramework=lit editorExtensions=codemirror`
     * emitted a `src/plugin.ts` that was red the moment it was generated. The sorting cannot be pushed
     * into the partials: each one knows only itself, and which others are beside it is the answer set.
     */
    sortImports(text: string): string {
      return sortImportStatements(text);
    }
  };

  const renderedFiles: GeneratedFile[] = [];

  for (const registeredPath of templateFiles) {
    const destinationPath = getDestinationPath(registeredPath, answers);
    const isAsset = ASSET_EXTENSIONS.has(extname(registeredPath));
    const ejsPath = findTemplate(`${registeredPath}.ejs`);

    let rendered: Buffer | string;
    if (isAsset) {
      // No `.ejs` suffix: an asset template is the emitted file, byte for byte.
      currentTemplatePath = registeredPath;
      rendered = readFileSync(findTemplate(registeredPath) ?? join(templatesDirectory, registeredPath));
    } else if (ejsPath === null) {
      currentTemplatePath = `${registeredPath}.ejs`;
      rendered = (templateContext['render'] as (section?: string) => string)();
    } else {
      currentTemplatePath = `${registeredPath}.ejs`;
      try {
        // eslint-disable-next-line import-x/no-named-as-default-member -- This is the standard EJS API.
        rendered = ejs.render(readFileSync(ejsPath, 'utf-8'), templateContext);
      } catch (error: unknown) {
        // A built-in template that is not valid EJS is emitted as written. An overlay's is the user's own
        // Mistake, and emitting its raw `<%` source into the project would hide it.
        if (overlay && ejsPath.startsWith(overlay.directory)) {
          throw new Error(`${ejsPath} failed to render: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
        }
        rendered = readFileSync(ejsPath, 'utf-8');
      }
    }

    renderedFiles.push({ content: rendered, destinationPath });
  }

  // The showcase's modules are upstream's code blocks, extracted, wrapped and type-checked by the sync rather than
  // Composed from the answers, so they are written as the sync left them. Nothing in them depends on the answers.
  if (answers.preset === DOCS_SHOWCASE_PRESET) {
    renderedFiles.push(...readDocsShowcaseFiles(join(getScriptDirectory(), '..')));
  }

  return writeGeneratedFiles(renderedFiles, targetDirectory, currentVersion, existingConfig, projectFormatter);
}

/**
 * Resolves a registered template path to the path the generated project gets, substituting answers.
 *
 * Exported so the plan-level checks decide "do two registered files land on the same destination?" by
 * the same rule the generator writes them, rather than by a second copy of it that could drift.
 */
export function getDestinationPath(templatePath: string, answers: Answers): string {
  return templatePath.replaceAll(/%= (?<AnswerKey>.+?) %/g, (_match: string, ...arguments_: unknown[]) => String(answers[String(arguments_[0]) as keyof Answers]));
}

/**
 * `templates/default` never changes under a running generator, so it is walked once rather than once per project.
 */
const builtInTemplateIndexes = new Map<string, ReadonlyMap<string, string>>();

export function getScriptDirectory(): string {
  return dirname(fileURLToPath(import.meta.url));
}

/**
 * Whether a template file on disk is a partial rather than a template of its own.
 *
 * A partial is `<base>_<partialName>.ejs` or `<base>@<section>_<partialName>.ejs`, so the tail after the
 * LAST `_` decides, and only when that tail is a partial name -- which {@link PARTIAL_NAME_PATTERN} makes
 * kebab-case. `bug_report.yml.ejs` ends in `report.yml`, which no partial can be called, so it is a plain
 * template and emits `bug_report.yml`. Reading any `_` as the marker is what made the real plugins' own
 * issue-template names impossible to emit: the file was silently skipped, and everything that checked
 * for the directory still passed.
 *
 * Only a path on disk is classified. A registered path never names a partial -- `addFiles` takes the
 * emitted file's path, and `render()` builds each partial's name itself -- so the render loop does not ask.
 */
export function isPartialTemplatePath(templatePath: string): boolean {
  const fileName = (templatePath.split('/').pop() ?? '').replace(/\.ejs$/, '');
  const markerIndex = fileName.lastIndexOf('_');
  return markerIndex > 0 && PARTIAL_NAME_PATTERN.test(fileName.slice(markerIndex + 1));
}

export function loadConfig(directory: string): GeneratorConfig | null {
  const configPath = join(directory, CONFIG_FILE_NAME);
  return existsSync(configPath) ? (JSON.parse(readFileSync(configPath, 'utf-8')) as GeneratorConfig) : null;
}

/**
 * Applies the answers a preset pins, so every path that renders a project sees the answers the prompt would have given.
 *
 * @param answers - The answers as given.
 * @returns The answers the project is built from.
 */
export function pinPresetAnswers(answers: Answers): Answers {
  return answers.preset === 'demo' ? { ...answers, ...DEMO_PINNED_ANSWERS } : answers;
}

/**
 * The config with every recorded file re-hashed from disk, for right after the generator's own initial format.
 *
 * That format runs after the hashes were recorded, so without this every file it rewrote would read as
 * hand-edited on the next update. Only safe while nobody else has touched the files, which is why it is
 * called straight after the format and before the initial commit -- never on an update.
 */
export function recordHashesOnDisk(targetDirectory: string, config: GeneratorConfig): GeneratorConfig {
  const fileHashes: Record<string, string> = {};
  for (const [destinationPath, hash] of Object.entries(config.fileHashes)) {
    const fullPath = join(targetDirectory, destinationPath);
    fileHashes[destinationPath] = existsSync(fullPath) ? sha256(readFileSync(fullPath)) : hash;
  }
  return { ...config, fileHashes };
}

/**
 * Sorts a run of `import` statements by the module each one names.
 *
 * A statement may span several lines -- a named-import list is written one name per line here -- so a
 * new statement starts only at a line beginning with `import `, and every other line belongs to the
 * statement above it. Blocks are compared by the specifier in their trailing `from '...'`, which is what an import-sorting lint rule
 * asks for within one group. A side-effect import (`import './x.ts';`) has no `from`, and its own text
 * is then the key.
 *
 * A run of `//` comment lines directly above an `import` belongs to it and travels with it. Without that,
 * an `eslint-disable-next-line` written above one import was carried along by the one BEFORE it and
 * landed on whatever the sort put next -- which is both an unused directive and a live violation on the
 * statement it left behind. This is a line walk rather than a split for that reason: splitting on the
 * newline before `import ` ALSO fires between a comment and the import under it, which cuts the comment
 * loose as a block of its own, sorted by its own text.
 */
export function sortImportStatements(text: string): string {
  const blocks: string[][] = [];
  let pendingComments: string[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      continue;
    }

    if (line.startsWith('import ')) {
      blocks.push([...pendingComments, line]);
      pendingComments = [];
    } else if (line.startsWith('//')) {
      pendingComments.push(line);
    } else {
      blocks.at(-1)?.push(line);
    }
  }

  if (blocks.length === 0) {
    return text;
  }

  // A comment with no import below it stays last, where it was.
  blocks.at(-1)?.push(...pendingComments);
  const statements = blocks.map((block) => block.join('\n'));
  statements.sort((a, b) => importedModule(a).localeCompare(importedModule(b)));
  return `${statements.join('\n')}\n`;
}

/**
 * Writes generated files into a project and records the hash of each, skipping every file the user has edited
 * since the generator last wrote it.
 *
 * Shared by the templates and the official sample, so both keep the same update contract: a file matching
 * neither its recorded hash nor the new content is the user's, and so is a file at a path the generator never
 * wrote.
 *
 * @param files - Each file's path in the project and its content. A `Buffer` is compared and written byte for byte.
 * @param targetDirectory - The project directory.
 * @param currentVersion - The generator's version, recorded in the config.
 * @param existingConfig - The config of the previous generation, or `null` when creating.
 * @param projectFormatter - The project's installed formatter, on an update.
 * @returns The new config, also written to {@link CONFIG_FILE_NAME}.
 */
export function writeGeneratedFiles(
  files: readonly GeneratedFile[],
  targetDirectory: string,
  currentVersion: string,
  existingConfig: GeneratorConfig | null,
  projectFormatter?: null | ProjectFormatter
): GeneratorConfig {
  const newConfig: GeneratorConfig = {
    fileHashes: {},
    generatorVersion: currentVersion
  };

  const skipped: string[] = [];
  const updated: string[] = [];
  const created: string[] = [];
  const written: string[] = [];

  for (const { content: rendered, destinationPath } of files) {
    const fullDestinationPath = join(targetDirectory, destinationPath);
    const newHash = sha256(rendered);

    if (existingConfig && existsSync(fullDestinationPath)) {
      const currentContent = Buffer.isBuffer(rendered) ? readFileSync(fullDestinationPath) : readFileSync(fullDestinationPath, 'utf-8');
      const currentHash = sha256(currentContent);
      const originalHash = existingConfig.fileHashes[destinationPath];

      if (matchesRender(currentHash, newHash, projectFormatter, destinationPath, rendered)) {
        newConfig.fileHashes[destinationPath] = currentHash;
        continue;
      }

      if (originalHash === undefined) {
        skipped.push(destinationPath);
        // The generator never wrote this path -- a template new in this version, or an answer that now
        // Registers it -- so the file there is the user's own. Recording no hash keeps it skipped on every
        // Later update, until it matches a render or the user deletes it to take the generator's version.
        continue;
      }

      if (currentHash !== originalHash) {
        skipped.push(destinationPath);
        // Keep the hash the generator wrote, not the user's. Recording the user's made the next update read
        // The edit as untouched and overwrite it, reported as an ordinary "Updated". The file stays skipped
        // Until it matches a render again, or the user deletes it to take the generator's version back.
        newConfig.fileHashes[destinationPath] = originalHash;
        continue;
      }

      updated.push(destinationPath);
    } else {
      created.push(destinationPath);
    }

    newConfig.fileHashes[destinationPath] = newHash;

    const destinationDirectory = dirname(fullDestinationPath);
    if (!existsSync(destinationDirectory)) {
      mkdirSync(destinationDirectory, { recursive: true });
    }

    writeFileSync(fullDestinationPath, rendered);
    written.push(destinationPath);
  }

  formatWrittenFiles(projectFormatter, targetDirectory, written, newConfig);

  const configPath = join(targetDirectory, CONFIG_FILE_NAME);
  writeFileSync(configPath, `${JSON.stringify(newConfig, null, JSON_INDENT_SPACES)}\n`);

  if (existingConfig) {
    logUpdateSummary(updated, created, skipped);
  }

  return newConfig;
}

/**
 * Registers what an overlay declares. Its templates need no registration: `copyTemplates` finds them by path.
 */
function applyOverlay(builder: TemplateBuilder, overlay: Overlay): void {
  builder.addFiles([...overlay.files]);
  for (const packageName of overlay.packages) {
    builder.addPackage(packageName);
  }
  for (const badge of overlay.badges) {
    builder.addBadge(badge);
  }
  for (const partial of overlay.partials) {
    builder.addPartial(partial);
  }
}

/**
 * Whether a demo override and the answer actually chosen want different JSX runtimes.
 *
 * The demo preset deliberately forces a SECOND answer into a question so the demo vault shows every
 * feature -- and that works for everything except the one setting a project can only hold one of.
 * `jsx` / `jsxImportSource` are compiler options, not per-file ones, and they are global twice over: once
 * in `tsconfig.json`, once more in whichever bundler config was chosen (`build.ts@bundler_esbuild@options_*`
 * writes them directly, `rollup.config.ts@post-plugin_*` a whole `babel({...})` block, `vite.config.ts` a
 * plugin). Forcing react in beside `preact` or `solid` therefore emitted a duplicate `"jsx"` key and
 * components compiled against the wrong runtime -- TS2345, `Element` is not assignable.
 *
 * So the explicit answer wins and the override is skipped, which is the same call the demo + biome linter
 * case makes through `DemoOverride.exclusive`. Only the three JSX frameworks declare a
 * `jsxImportSource`: `svelte` and `vue` compile their own single-file components and `lit` uses tagged
 * templates, so all three stay forced beside anything.
 */
function conflictsOverJsxRuntime(chosen: FeatureOption, demo: FeatureOption): boolean {
  return chosen.jsxImportSource !== undefined
    && demo.jsxImportSource !== undefined
    && chosen.jsxImportSource !== demo.jsxImportSource;
}

/**
 * The funding values the templates read, all derived from the one resolved platform.
 *
 * `fundingUrl` overrides the stored answer, so the manifest, the README and `FUNDING.yml` cannot disagree.
 * The stored answer is only ever what is shown for `custom`, the one platform with no handle.
 */
/**
 * Formats what an update wrote the way the project's `format` would, and records it as formatted, so the update
 * leaves `format:check` green and the next update reads these files as the generator's.
 */
function formatWrittenFiles(projectFormatter: null | ProjectFormatter | undefined, targetDirectory: string, written: readonly string[], config: GeneratorConfig): void {
  const textFiles = written.filter((destinationPath) => !ASSET_EXTENSIONS.has(extname(destinationPath)));
  if (!projectFormatter || textFiles.length === 0) {
    return;
  }
  projectFormatter.formatFiles(textFiles);
  for (const destinationPath of textFiles) {
    config.fileHashes[destinationPath] = sha256(readFileSync(join(targetDirectory, destinationPath)));
  }
}

function getBuiltInTemplateIndex(templatesDirectory: string): ReadonlyMap<string, string> {
  let index = builtInTemplateIndexes.get(templatesDirectory);
  if (index === undefined) {
    index = indexTemplateDirectory(templatesDirectory);
    builtInTemplateIndexes.set(templatesDirectory, index);
  }
  return index;
}

const CSPELL_MIN_WORD_LENGTH = 4;

/**
 * The `cspell.json` words that come from the answers rather than the tools: the author's GitHub name, the words of the
 * author's name, which `LICENSE` and the README's `## License` line carry, and `mnaoumov`, the scope of the `@mnaoumov` packages
 * the templates import and link. A surname no dictionary knows would otherwise fail the first commit's spellcheck. The
 * name is split where cspell splits a word, and a word shorter than cspell's default `minWordLength` of 4 is left out,
 * because cspell never checks one.
 *
 * The words of the plugin's name and id are there too, because both are often coined and reach the manifest, the README,
 * the class names and the demo vault. So are those of the funding handle, which `FUNDING.yml` carries. They are listed in
 * lower case and without splitting on an inner capital: the templates also write `CodeScript` as `codescript`, in the
 * sample code block language, and cspell looks a word up whole before it splits it.
 *
 * cspell compares words case-insensitively, so each word is listed once.
 */
function getCspellIdentityWords(answers: Answers): string[] {
  const nameWords = answers.authorName.split(/[^\p{L}\p{M}']+/u)
    .map((word) => word.replaceAll(/^'+|'+$/gu, ''));
  const coinedWords = [answers.pluginName, answers.pluginId, answers.fundingUsername]
    .flatMap((answer) => answer.toLowerCase().match(/\p{L}+/gu) ?? []);
  const checkedWords = [...nameWords, ...coinedWords].filter((word) => word.length >= CSPELL_MIN_WORD_LENGTH);
  const words = [answers.authorGitHubName, 'mnaoumov', ...checkedWords];
  return words.filter((word, index) => words.findIndex((other) => other.toLowerCase() === word.toLowerCase()) === index);
}

function getFundingTemplateContext(answers: Answers): Record<string, string> {
  const funding = resolveFunding(answers);
  return {
    _fundingSupportLink: funding?.getSupportLink(answers) ?? '',
    _fundingYmlKey: funding?.fundingYmlKey ?? '',
    _fundingYmlValue: funding?.getFundingYmlValue(answers) ?? '',
    fundingUrl: funding?.getUrl(answers) ?? ''
  };
}

/**
 * The linkinator `skip` patterns for the plugin's own pages, read by `linkinator.config.json`: its GitHub repository,
 * and its page in the Community directory, which answers 404 until the plugin is listed there.
 *
 * Anchored at the start, so the `BRAT` install link, which carries the repository URL in its query, is
 * still checked. linkinator splits a `skip` entry on whitespace and commas, which a GitHub name and a
 * plugin id cannot contain.
 */
function getOwnLinkPatterns(answers: Answers): string[] {
  const ownUrls = [
    `https://github.com/${answers.authorGitHubName}/obsidian-${answers.pluginId}`,
    `https://community.obsidian.md/plugins/${answers.pluginId}`
  ];
  // Not `RegExp.escape`, which escapes a leading letter and every `-` as `\xNN` and leaves the emitted file unreadable.
  return ownUrls.map((url) => `^${url.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}(?:[/.?#]|$)`);
}

function importedModule(block: string): string {
  return /(?:from )?'(?<Module>[^']+)';$/.exec(block)?.groups?.['Module'] ?? block;
}

function logUpdateSummary(updated: string[], created: string[], skipped: string[]): void {
  if (updated.length > 0) {
    log.success(`Updated ${String(updated.length)} file(s):`);
    for (const f of updated) {
      log.info(`  ${f}`);
    }
  }

  if (created.length > 0) {
    log.success(`Created ${String(created.length)} new file(s):`);
    for (const f of created) {
      log.info(`  ${f}`);
    }
  }

  if (skipped.length > 0) {
    log.warn(`Skipped ${String(skipped.length)} file(s) with local modifications:`);
    for (const f of skipped) {
      log.info(`  ${f}`);
    }
  }

  if (updated.length === 0 && created.length === 0) {
    log.info('Everything is already up to date.');
  }
}

/**
 * Whether the file on disk is the render -- as rendered, or as the project's formatter writes it. Without the
 * second, every file prettier or biome rewrote matched neither the recorded hash nor the render, and was
 * skipped as hand-edited on every update.
 */
function matchesRender(currentHash: string, newHash: string, projectFormatter: null | ProjectFormatter | undefined, destinationPath: string, rendered: Buffer | string): boolean {
  if (currentHash === newHash) {
    return true;
  }
  if (!projectFormatter || typeof rendered !== 'string') {
    return false;
  }
  const formatted = projectFormatter.formatContent(destinationPath, rendered);
  return formatted !== null && sha256(formatted) === currentHash;
}

function sha256(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * The framework jest config's `coveragePathIgnorePatterns` property, or `''` when nothing is left out.
 *
 * Built here because the property exists only with entries, and its list must not end in a comma. Jest's own default
 * is restated first, because the option replaces it.
 */
function toJestCoveragePathIgnorePatterns(excludes: readonly CoverageExclude[]): string {
  if (excludes.length === 0) {
    return '';
  }
  const entries = [
    '    \'/node_modules/\'',
    ...excludes.map((exclude) => `    // ${exclude.reason}\n    '${exclude.jestPattern.replaceAll('\\', '\\\\')}'`)
  ];
  return `  // Replaces jest's default, which is why \`/node_modules/\` is listed.\n  coveragePathIgnorePatterns: [\n${entries.join(',\n')}\n  ],\n`;
}

/**
 * A free-text answer as Markdown prose: verbatim, except that a `<` which would open an HTML tag outside a code span
 * becomes `\<`. A bare `<kbd>` disappears from the page and fails `MD033`. An entity would show as itself inside a code
 * span, and `plugin-readme-description` reads `\<` as the manifest's `<` but not `&lt;`.
 */
function toMarkdownText(value: string): string {
  return value.replaceAll(/(?<fence>`+).+?\k<fence>|<(?=[a-z/!?])/gi, (match) => match === '<' ? '\\<' : match);
}

function toObjectLiteral(options: readonly BuildOption[]): string {
  return options.length === 0 ? '{}' : `{\n${options.map((option) => `  ${option.key}: ${option.value}`).join(',\n')}\n}`;
}

function toTsconfigExtendsJson(extraConfigs: readonly string[]): string {
  const base = JSON.stringify('@tsconfig/strictest/tsconfig.json');
  // One entry per line: dprint keeps a list as it is written, and the base and two presets overflow one line.
  return extraConfigs.length === 0 ? base : `[\n${[base, ...extraConfigs.map((config) => JSON.stringify(config))].map((config) => `    ${config}`).join(',\n')}\n  ]`;
}

/**
 * The framework vitest config's `context.coverageExclude.push(...)` statement, or `''` when nothing is left out.
 *
 * One call carrying every entry, each under its reason: two consecutive `push` calls fail the shared config's
 * `unicorn/prefer-single-call`, and the list must not end in a comma.
 */
function toVitestCoverageExcludePush(excludes: readonly CoverageExclude[]): string {
  if (excludes.length === 0) {
    return '';
  }
  const entries = excludes.map((exclude) => `      // ${exclude.reason}\n      '${exclude.glob}'`);
  return `    context.coverageExclude.push(\n${entries.join(',\n')}\n    );\n`;
}

/**
 * A string as an item of a YAML flow list: plain where YAML reads it back as that string, otherwise single-quoted.
 */
function toYamlFlowScalar(value: string): string {
  return /^[a-z][\w./-]*$/i.test(value) ? value : `'${value.replaceAll('\'', '\'\'')}'`;
}
