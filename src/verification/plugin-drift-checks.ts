import type {
  ClassDeclaration,
  ImportDeclaration,
  SourceFile,
  Statement
} from 'typescript';

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync
} from 'node:fs';
import { join } from 'node:path';
import {
  canHaveModifiers,
  createSourceFile,
  getModifiers,
  isClassDeclaration,
  isEnumDeclaration,
  isFunctionDeclaration,
  isImportDeclaration,
  isInterfaceDeclaration,
  isNamedImports,
  isNamespaceImport,
  isStringLiteral,
  isTypeAliasDeclaration,
  isVariableStatement,
  ScriptTarget,
  SyntaxKind
} from 'typescript';

import type { Answers } from '../answers/answers.ts';

import { makeAnswers } from '../answers/answer-space.ts';
import { CONFIG_FILE_NAME } from '../answers/answers.ts';

/**
 * One accepted difference, as recorded in `plugin-drift-baseline.json`.
 */
export interface BaselineEntry {
  /**
   * How many plugins carried the trait when the entry was written, so a moved count is re-reported.
   */
  readonly pluginCount: number;
  /**
   * The condition that makes the difference deliberate, in enough detail to re-judge it later.
   */
  readonly why: string;
}

/**
 * One way the recorded baseline and the findings fail to correspond.
 */
export interface BaselineViolation {
  readonly detail: string;
  /**
   * The `<dimension>/<kind>/<key>` the entry is filed under.
   */
  readonly key: string;
  readonly kind: BaselineViolationKind;
}

/**
 * How a baseline and the findings can fail to correspond.
 *
 * All three matter equally, for the same reason `pinned-versions.json` is reconciled both ways: a record that
 * silently drifts from what it describes is worse than no record. `stale-baseline-entry` is the one
 * that is easy to forget -- fixing a drift without deleting its entry leaves the file claiming a
 * difference that no longer exists.
 */
export type BaselineViolationKind =
  | 'baseline-count-moved'
  | 'stale-baseline-entry'
  | 'unbaselined-drift';

/**
 * What is being compared.
 *
 * Dependencies and tsconfig `types` are deliberately absent. Both were already settled by following
 * the real plugins -- the generator now installs `@obsidian-typings/obsidian-public-latest` and names it in
 * `types` -- so re-reporting them here would re-litigate a closed decision rather than find anything.
 */
export type DriftDimension =
  | 'framework-modules'
  | 'layout'
  | 'plugin-shape'
  | 'scripts'
  | 'workflows';

/**
 * One way the generated project and the real plugins disagree.
 */
export interface DriftFinding {
  readonly dimension: DriftDimension;
  /**
   * The generated project's value, or `null` when it does not carry the trait at all.
   */
  readonly generatedValue: null | string;
  readonly key: string;
  readonly kind: DriftKind;
  /**
   * How many of the real plugins carry this trait.
   */
  readonly pluginCount: number;
  /**
   * How many plugins were compared, so `pluginCount` can be read as a proportion.
   */
  readonly pluginTotal: number;
  /**
   * The real plugins' consensus value, or `''` when the trait is presence-only.
   */
  readonly pluginValue: string;
  /**
   * How many plugins hold {@link pluginValue}. The rest of {@link pluginCount} hold another value.
   */
  readonly pluginValueCount: number;
}

/**
 * How the generated project differs from the real plugins on one trait.
 *
 * `partial` is separate from `missing` because the two need different judgements. A trait every plugin
 * has and the generator lacks is a gap; a trait 25 of 29 have is a call about whether the scaffold
 * should take a side, and the count is the whole of the evidence for making it.
 */
export type DriftKind =
  | 'differs'
  | 'extra'
  | 'missing'
  | 'partial';

/**
 * What the real plugins agree on, and how strongly.
 */
export interface PluginConsensus {
  /**
   * How many plugins were profiled.
   */
  readonly total: number;
  readonly traits: ReadonlyMap<DriftDimension, ReadonlyMap<string, PluginTrait>>;
}

/**
 * One trait as the real plugins hold it.
 */
export interface PluginTrait {
  /**
   * How many plugins carry the trait at all.
   */
  readonly count: number;
  /**
   * The most common value among the plugins that carry it.
   */
  readonly value: string;
  /**
   * How many plugins hold {@link value}.
   */
  readonly valueCount: number;
}

/**
 * A project reduced to the traits this tier compares: dimension, then trait key, then trait value.
 */
export type ProjectProfile = ReadonlyMap<DriftDimension, ReadonlyMap<string, string>>;

/**
 * The fields this tier reads out of a `package.json`.
 */
interface PackageJsonFields {
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  readonly scripts?: Record<string, string>;
}

/**
 * The answers that reproduce what the real plugins actually are.
 *
 * The load-bearing decision of this tier. Comparing a `webpack + biome + jest` generation against the
 * real plugins would report drift that is really just "the user answered differently" -- noise that would
 * swamp the signal and make the baseline meaningless. Every value below was measured across the real plugins
 * rather than chosen: vitest and esbuild are unanimous, `@obsidian-typings/obsidian-public-latest` is
 * in all 32 `devDependencies` (so `with-unofficial`), 30 of 32 manifests say `isDesktopOnly: false`,
 * all 32 carry `.github/FUNDING.yml` naming Buy Me a Coffee and an `ISSUE_TEMPLATE/` directory, every README
 * ends its badge line with the `coverage: 100%` badge, and 25 of 32 lint commits.
 *
 * `gitHubActions` is the one no answer matches exactly. 31 of 32 carry the `release.yml` that
 * `ci-and-release` emits, and none carries its `ci.yml`, which the baseline records.
 */
export const PLUGIN_SHAPED_ANSWERS: Readonly<Partial<Answers>> = {
  apiSubset: 'with-unofficial',
  bundler: 'esbuild',
  commitLinting: 'conventional-commits',
  coverageBadge: 'coverage-badge',
  e2eTestRunner: 'none',
  editorExtensions: 'none',
  formatter: 'dprint',
  fundingPlatform: 'buy-me-a-coffee',
  fundingUrl: '',
  fundingUsername: 'testuser',
  gitHubActions: 'ci-and-release',
  gitHubIssueTemplates: 'bug-and-feature',
  // What every real plugin's toolkit build does when given no `reload`.
  hotReload: 'hot-reload-plugin',
  internationalization: 'none',
  linter: 'eslint',
  markdownLinter: 'markdownlint',
  packageManager: 'npm',
  platformSupport: 'desktop-and-mobile',
  spellChecker: 'cspell',
  styling: 'scss',
  testRunner: 'vitest',
  uiFramework: 'none',
  wasmSupport: 'none'
};

/**
 * The two files that make a directory one of the real plugins -- the same test PROJECTS.md applies.
 */
const PLUGIN_MARKER_FILES = ['manifest.json', 'src/main.ts'];

/**
 * Directories never walked on the generated side.
 *
 * The real-plugin side does not need them: `git ls-files` reports only tracked paths, and every one of these
 * is ignored in every real plugin repo.
 */
const IGNORED_DIRECTORIES = new Set([
  '.git',
  'coverage',
  'dist',
  'node_modules'
]);

/**
 * Files excluded from the `layout` dimension on both sides.
 *
 * Each is an artefact of running or installing the project rather than of scaffolding it, so its
 * presence says nothing about whether the two shapes agree. The lockfiles are the reason this list
 * exists at all: every real plugin repo tracks one and no freshly generated project has one, because the
 * install that writes it has not happened yet.
 */
const IGNORED_FILES = new Set([
  '.env',
  'bun.lock',
  'bun.lockb',
  'package-lock.json',
  'pnpm-lock.yaml',
  'tsconfig.tsbuildinfo',
  'yarn.lock'
]);

/**
 * 32 MiB -- far beyond what `git ls-files` needs on the largest real plugin repo, which lists a few hundred paths.
 */
const MAX_GIT_OUTPUT = 33_554_432;

/**
 * The share of the real plugins that must carry a trait before its absence is worth reporting as `partial`.
 *
 * Without a floor this dimension is unusable rather than merely noisy: the first run produced 1793
 * findings, and all but a few dozen were a single plugin's own content -- every note, screenshot and
 * vendored `node_modules` file under one demo vault, each carried by exactly 1 of 29 and each reported
 * as something the generator "emits nothing" for. Below a majority the real plugins do not have a shape to
 * match; it has one plugin's contents. A majority is also the honest reading of the question the
 * `partial` kind exists to ask -- whether the scaffold should take the real plugins' side on something the
 * real plugins themselves are divided about.
 */
const PARTIAL_REPORTING_FLOOR = 0.5;

/**
 * The `src/` files whose shape the `plugin-shape` dimension reads.
 */
const PLUGIN_SHAPE_FILES = [
  'src/main.ts',
  'src/plugin.ts',
  'src/plugin-settings.ts',
  'src/plugin-settings-component.ts',
  'src/plugin-settings-tab.ts'
];

/**
 * The package every compared plugin declares, because both compared presets are built on it.
 */
const TOOLKIT_PACKAGE = '@mnaoumov/obsidian-dev-toolkit';

const WORKFLOWS_PREFIX = '.github/workflows/';

/**
 * Reduces the profiled plugins to what it agrees on.
 *
 * A trait's value can differ between plugins that both carry it, so the consensus value is the most
 * common one, and ties break on the value itself -- which keeps the result stable across runs rather
 * than dependent on the order the directories happened to be read in.
 */
export function buildConsensus(profiles: readonly ProjectProfile[]): PluginConsensus {
  const valueCounts = new Map<DriftDimension, Map<string, Map<string, number>>>();

  for (const profile of profiles) {
    for (const [dimension, dimensionTraits] of profile) {
      const dimensionCounts = valueCounts.get(dimension) ?? new Map<string, Map<string, number>>();
      valueCounts.set(dimension, dimensionCounts);

      for (const [key, value] of dimensionTraits) {
        const counts = dimensionCounts.get(key) ?? new Map<string, number>();
        dimensionCounts.set(key, counts);
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
  }

  const traits = new Map<DriftDimension, ReadonlyMap<string, PluginTrait>>();
  for (const [dimension, dimensionCounts] of valueCounts) {
    const dimensionTraits = new Map<string, PluginTrait>();
    traits.set(dimension, dimensionTraits);

    for (const [key, counts] of dimensionCounts) {
      let total = 0;
      let best = '';
      let bestCount = -1;
      for (const [value, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
        total += count;
        if (!(count > bestCount)) {
          continue;
        }

        best = value;
        bestCount = count;
      }
      dimensionTraits.set(key, { count: total, value: best, valueCount: bestCount });
    }
  }

  return { total: profiles.length, traits };
}

/**
 * Every way the generated project disagrees with the real plugins.
 *
 * Only unanimous traits produce a `missing` or a `differs`: a scaffold cannot be called wrong for
 * lacking something two thirds of the real plugins also lack. A trait no real plugin has is `extra`, and one
 * that most but not all carry is `partial` -- reported only when the generator lacks it (a generator
 * that already has it is on the majority's side, so there is nothing left to decide) and only above
 * {@link PARTIAL_REPORTING_FLOOR}, without which this drowns in one plugin's own content.
 */
export function compareToPlugins(consensus: PluginConsensus, generated: ProjectProfile): DriftFinding[] {
  const findings: DriftFinding[] = [];

  // The union, not the real plugins' dimensions alone: a dimension the real plugins have no trait in at all would
  // Otherwise never be scanned, and everything the generator emits under it would go unreported.
  const dimensions = new Set<DriftDimension>([...consensus.traits.keys(), ...generated.keys()]);

  for (const dimension of dimensions) {
    const pluginTraits = consensus.traits.get(dimension) ?? new Map<string, PluginTrait>();
    const generatedTraits = generated.get(dimension) ?? new Map<string, string>();

    for (const [key, trait] of pluginTraits) {
      const generatedValue = generatedTraits.get(key) ?? null;
      const base = {
        dimension,
        generatedValue,
        key,
        pluginCount: trait.count,
        pluginTotal: consensus.total,
        pluginValue: trait.value,
        pluginValueCount: trait.valueCount
      };

      if (trait.count < consensus.total) {
        if (generatedValue === null && trait.count >= consensus.total * PARTIAL_REPORTING_FLOOR) {
          findings.push({ ...base, kind: 'partial' });
        }
        continue;
      }

      if (generatedValue === null) {
        findings.push({ ...base, kind: 'missing' });
      } else if (generatedValue !== trait.value) {
        findings.push({ ...base, kind: 'differs' });
      }
    }

    for (const [key, value] of generatedTraits) {
      if (!pluginTraits.has(key)) {
        findings.push({
          dimension,
          generatedValue: value,
          key,
          kind: 'extra',
          pluginCount: 0,
          pluginTotal: consensus.total,
          pluginValue: '',
          pluginValueCount: 0
        });
      }
    }
  }

  return findings.sort((a, b) => traitKey(a).localeCompare(traitKey(b)));
}

/**
 * One finding, as a line a reader can act on.
 */
export function describeFinding(finding: DriftFinding): string {
  const proportion = `${String(finding.pluginCount)}/${String(finding.pluginTotal)}`;
  const descriptions: Record<DriftKind, string> = {
    differs: `Every real plugin has this, ${String(finding.pluginValueCount)}/${String(finding.pluginTotal)} of them as ${JSON.stringify(finding.pluginValue)}; the generator emits ${JSON.stringify(finding.generatedValue)}.`,
    extra: `The generator emits ${JSON.stringify(finding.generatedValue)}; no real plugin has this.`,
    missing: `Every real plugin (${proportion}) has this; the generator emits nothing.`,
    partial: `${proportion} of the real plugins have this; the generator emits nothing.`
  };

  return descriptions[finding.kind];
}

/**
 * The real plugins' directories under `rootDir`.
 *
 * The membership test is PROJECTS.md's, applied to the filesystem rather than copied from it: a
 * `manifest.json` and a `src/main.ts` in the repo root. Reading the roster instead would tie this repo
 * to a file outside it and inherit whatever that file has drifted into -- it currently says 28 and
 * omits a plugin that is plainly on disk.
 *
 * A plugin this generator scaffolded is left out, recognized by the {@link CONFIG_FILE_NAME} it carries.
 * Such a plugin echoes the generator's own output back, so counting it measures the generator against
 * itself: the first three moved every unanimous count and turned 16 of the generator's extras into traits
 * "the real plugins" have.
 *
 * So is a plugin that does not declare {@link TOOLKIT_PACKAGE}. Both compared presets are built on that toolkit,
 * and a co-maintained plugin that keeps its author's own tooling shares none of its scripts. One such checkout
 * in the workspace makes no trait unanimous, which silently turns off every `missing` and `differs` finding.
 */
export function discoverPlugins(rootDirectory: string): string[] {
  if (!existsSync(rootDirectory)) {
    return [];
  }

  const found: string[] = [];
  for (const entry of readdirSync(rootDirectory)) {
    const candidate = join(rootDirectory, entry);
    if (!statSync(candidate).isDirectory()) {
      continue;
    }
    if (
      PLUGIN_MARKER_FILES.every((marker) => existsSync(join(candidate, marker)))
      && usesToolkit(candidate)
      && !existsSync(join(candidate, CONFIG_FILE_NAME))
    ) {
      found.push(candidate);
    }
  }

  return found.sort((a, b) => a.localeCompare(b));
}

/**
 * Reduces one project to its comparable traits.
 *
 * The same function runs over a real plugin and over a generated project, so the two sides cannot drift
 * into meaning different things by "scripts" or "layout". Only the file enumeration differs, and that is
 * passed in: {@link listTrackedFiles} for a checkout, {@link listGeneratedFiles} for a fresh render.
 */
export function extractProfile(projectDirectory: string, files: readonly string[]): ProjectProfile {
  const relevant = files.filter((file) => !IGNORED_FILES.has(lastSegment(file)));

  return new Map<DriftDimension, ReadonlyMap<string, string>>([
    ['framework-modules', extractFrameworkModules(projectDirectory, relevant)],
    ['layout', new Map(relevant.map((file) => [file, '']))],
    ['plugin-shape', extractPluginShape(projectDirectory)],
    ['scripts', extractScripts(projectDirectory)],
    ['workflows', new Map(relevant.filter((file) => file.startsWith(WORKFLOWS_PREFIX)).map((file) => [file, '']))]
  ]);
}

/**
 * The `<scope>/<dimension>/<kind>/<key>` a finding is filed under in the baseline.
 *
 * The scope is the preset the case was generated for, and it is part of the key rather than dropped
 * because the presets do not emit the same project. Without it, baselining a `demo`-only extra -- one of
 * the framework components that preset forces in -- would silence the same key under `all-in-one`, where
 * it would be a genuine surprise.
 */
export function findingKey(finding: DriftFinding, scope: string): string {
  return `${scope}/${traitKey(finding)}`;
}

/**
 * Every file in a freshly generated project.
 *
 * A walk rather than `git ls-files`, because the generator emits into a directory that is not yet a
 * repository -- `git init` runs later, in `main.ts`, and never during verification.
 */
export function listGeneratedFiles(projectDirectory: string): string[] {
  return walk(projectDirectory, '').sort((a, b) => a.localeCompare(b));
}

/**
 * Every file a real plugin tracks.
 *
 * `git ls-files` and not a walk: a checkout carries `node_modules`, build output and a real Obsidian
 * vault's worth of untracked state, and what the repo actually consists of is exactly the tracked set.
 * A directory that is not a repository yields nothing, which the caller reports rather than averaging
 * into the consensus as a plugin that happens to contain no files.
 */
export function listTrackedFiles(projectDirectory: string): string[] {
  const result = spawnSync('git', ['ls-files'], { cwd: projectDirectory, encoding: 'utf-8', maxBuffer: MAX_GIT_OUTPUT });
  return result.status === 0
    ? result.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .sort((a, b) => a.localeCompare(b))
    : [];
}

/**
 * The complete answers for one preset, shaped like the real plugins.
 */
export function pluginShapedAnswers(preset: string): Answers {
  return makeAnswers({ ...PLUGIN_SHAPED_ANSWERS, preset });
}

/**
 * Checks the findings against the recorded baseline, in both directions.
 *
 * Both directions, because only one of them is the obvious one. New drift with no entry fails, which is
 * what makes this a gate rather than a report; but an entry whose drift has gone also fails, so that
 * fixing something and forgetting to delete its justification cannot leave the file describing a
 * difference that no longer exists. A moved `pluginCount` fails too -- the count IS the evidence behind
 * most of these judgements, and a trait that went from 25 of 29 to 29 of 29 needs the call made again.
 */
export function reconcileBaseline(findingsByScope: ReadonlyMap<string, readonly DriftFinding[]>, baseline: Readonly<Record<string, BaselineEntry>>): BaselineViolation[] {
  const violations: BaselineViolation[] = [];
  const seen = new Set<string>();

  for (const [scope, findings] of findingsByScope) {
    for (const finding of findings) {
      const key = findingKey(finding, scope);
      seen.add(key);
      const entry = baseline[key];

      if (!entry) {
        violations.push({
          detail: describeFinding(finding),
          key,
          kind: 'unbaselined-drift'
        });
        continue;
      }

      if (entry.pluginCount !== finding.pluginCount) {
        violations.push({
          detail: `Recorded at ${String(entry.pluginCount)} of the real plugins, now ${String(finding.pluginCount)} of ${String(finding.pluginTotal)}. Re-judge: ${entry.why}`,
          key,
          kind: 'baseline-count-moved'
        });
      }
    }
  }

  for (const key of Object.keys(baseline).sort((a, b) => a.localeCompare(b))) {
    if (!seen.has(key)) {
      violations.push({
        detail: `No such difference any more. Delete the entry: ${baseline[key]?.why ?? ''}`,
        key,
        kind: 'stale-baseline-entry'
      });
    }
  }

  return violations;
}

function baseClassName(declaration: ClassDeclaration): null | string {
  for (const clause of declaration.heritageClauses ?? []) {
    if (clause.token !== SyntaxKind.ExtendsKeyword) {
      continue;
    }
    const [first] = clause.types;
    if (first) {
      return first.expression.getText();
    }
  }
  return null;
}

function exportedNames(statement: Statement): string[] {
  if (!isExported(statement)) {
    return [];
  }

  if (
    isClassDeclaration(statement)
    || isEnumDeclaration(statement)
    || isFunctionDeclaration(statement)
    || isInterfaceDeclaration(statement)
    || isTypeAliasDeclaration(statement)
  ) {
    return statement.name ? [statement.name.text] : [];
  }

  if (isVariableStatement(statement)) {
    return statement.declarationList.declarations.map((declaration) => declaration.name.getText());
  }

  return [];
}

const TOOLKIT_SPECIFIER_PREFIXES = ['@mnaoumov/', 'obsidian-dev-utils'];

/**
 * Which toolkit module each `scripts/*.ts` wraps, and what it takes from it.
 *
 * Both generations count: the `@mnaoumov` packages and the `obsidian-dev-utils` they replace, because the real
 * plugins compared here move from one to the other one repo at a time.
 *
 * The named imports are part of the trait rather than just the specifier, because the whole point of
 * the two-tier script strategy is that each script is a thin wrapper around one named function -- so
 * `buildClean` versus `buildCompileTypeScript` out of the same `script-utils/build` module is exactly
 * the difference worth catching.
 */
function extractFrameworkModules(projectDirectory: string, files: readonly string[]): Map<string, string> {
  const traits = new Map<string, string>();

  for (const file of files) {
    if (!file.startsWith('scripts/') || !file.endsWith('.ts')) {
      continue;
    }

    const source = parseSource(projectDirectory, file);
    if (!source) {
      continue;
    }

    const wrapped: string[] = [];
    for (const statement of source.statements) {
      if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) {
        continue;
      }
      const specifier = statement.moduleSpecifier.text;
      if (TOOLKIT_SPECIFIER_PREFIXES.every((prefix) => !specifier.startsWith(prefix))) {
        continue;
      }
      const names = importedNames(statement);
      wrapped.push(names.length === 0 ? specifier : `${specifier}#${names.join(',')}`);
    }

    if (wrapped.length > 0) {
      traits.set(file, wrapped.sort((a, b) => a.localeCompare(b)).join(' '));
    }
  }

  return traits;
}

/**
 * The shape of the plugin class and its settings trio.
 *
 * What a reader checks by eye when asking whether a generated project looks like a real one: which of
 * the files exist, what each one's exported class extends, and what each module exports. The base class
 * is the substance -- obsidian-lib's `PluginBase` rather than Obsidian's own `Plugin` is the
 * single clearest marker that a project is on a framework preset at all.
 */
function extractPluginShape(projectDirectory: string): Map<string, string> {
  const traits = new Map<string, string>();

  for (const file of PLUGIN_SHAPE_FILES) {
    const source = parseSource(projectDirectory, file);
    if (!source) {
      continue;
    }

    const exported: string[] = [];
    for (const statement of source.statements) {
      exported.push(...exportedNames(statement));

      if (!isClassDeclaration(statement) || !isExported(statement)) {
        continue;
      }

      const base = baseClassName(statement);
      if (base !== null) {
        traits.set(`${file}#extends`, base);
      }
    }

    traits.set(`${file}#exports`, exported.sort((a, b) => a.localeCompare(b)).join(','));
  }

  return traits;
}

/**
 * The `package.json` scripts, with the `jiti` runner read as `node`.
 *
 * Generated projects run `node scripts/*.ts`, and the real plugins move from `jiti` to it one repo at a time.
 * Which of the two runs a script is that migration's state, not a difference in shape, and comparing it would
 * report every script of every preset until the last plugin moves.
 */
function extractScripts(projectDirectory: string): Map<string, string> {
  const scripts = readPackageJson(projectDirectory)?.scripts ?? {};
  return new Map(Object.entries(scripts).map(([name, command]) => [name, command.replace(/^jiti (?=scripts\/)/, 'node ')]));
}

function importedNames(statement: ImportDeclaration): string[] {
  const clause = statement.importClause;
  if (!clause) {
    return [];
  }

  const names: string[] = [];
  if (clause.name) {
    names.push(clause.name.text);
  }

  const bindings = clause.namedBindings;
  if (bindings && isNamespaceImport(bindings)) {
    names.push(bindings.name.text);
  } else if (bindings && isNamedImports(bindings)) {
    for (const element of bindings.elements) {
      names.push(element.name.text);
    }
  }

  return names.sort((a, b) => a.localeCompare(b));
}

function isExported(statement: Statement): boolean {
  return canHaveModifiers(statement) ? getModifiers(statement)?.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword) ?? false : false;
}

/**
 * A path's last segment, for matching {@link IGNORED_FILES} wherever in the tree the file sits.
 */
function lastSegment(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * Parses one file, or `null` when it is absent -- absence is a trait here, not an error.
 */
function parseSource(projectDirectory: string, relativePath: string): null | SourceFile {
  const fullPath = join(projectDirectory, relativePath);
  return existsSync(fullPath) ? createSourceFile(relativePath, readFileSync(fullPath, 'utf-8'), ScriptTarget.ESNext, true) : null;
}

/**
 * One project's `package.json`, or `null` when it is absent or not JSON.
 */
function readPackageJson(projectDirectory: string): null | PackageJsonFields {
  const path = join(projectDirectory, 'package.json');
  if (!existsSync(path)) {
    return null;
  }

  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as PackageJsonFields;
  } catch {
    return null;
  }
}

/**
 * A finding without its scope -- the stable part, used for ordering the report.
 */
function traitKey(finding: DriftFinding): string {
  return `${finding.dimension}/${finding.kind}/${finding.key}`;
}

function usesToolkit(projectDirectory: string): boolean {
  const packageJson = readPackageJson(projectDirectory);
  return Object.hasOwn({ ...packageJson?.dependencies, ...packageJson?.devDependencies }, TOOLKIT_PACKAGE);
}

function walk(projectDirectory: string, relativeDirectory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(projectDirectory, relativeDirectory))) {
    if (IGNORED_DIRECTORIES.has(entry)) {
      continue;
    }
    const relativePath = relativeDirectory === '' ? entry : `${relativeDirectory}/${entry}`;
    if (statSync(join(projectDirectory, relativePath)).isDirectory()) {
      found.push(...walk(projectDirectory, relativePath));
    } else {
      found.push(relativePath);
    }
  }
  return found;
}
