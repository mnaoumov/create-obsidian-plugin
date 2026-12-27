export const CONFIG_FILE_NAME = '.create-obsidian-plugin.json';

export const Mode = {
  Create: 'create',
  Update: 'update'
} as const;

export interface Answers {
  readonly apiSubset: string;
  readonly authorGitHubName: string;
  readonly authorName: string;
  readonly bundler: string;
  readonly commitLinting: string;
  readonly coverageBadge: string;
  readonly currentYear: number;
  readonly defaultBranch: string;
  readonly e2eTestRunner: string;
  readonly editorExtensions: string;
  readonly formatter: string;
  readonly fundingPlatform: string;
  readonly fundingUrl: string;
  readonly fundingUsername: string;
  readonly gitHubActions: string;
  readonly gitHubIssueTemplates: string;
  readonly hotReload: string;
  readonly internationalization: string;
  readonly linter: string;
  readonly markdownLinter: string;
  readonly obsidianConfigFolder: string;
  readonly packageManager: string;
  readonly platformSupport: string;
  readonly pluginDescription: string;
  readonly pluginId: string;
  readonly pluginName: string;
  readonly preset: string;
  readonly spellChecker: string;
  readonly styling: string;
  readonly testRunner: string;
  readonly uiFramework: string;
  readonly wasmSupport: string;
}

export interface GeneratorConfig {
  readonly answers?: Answers;
  /**
   * The overlay directory the project was generated with, relative to the project where possible. Recorded
   * so an update re-applies it: the updater compares each file against the hash it recorded, so an overlay
   * dropped on the next run would silently revert every file it had overridden.
   */
  readonly customTemplate?: string;
  readonly fileHashes: Record<string, string>;
  readonly generatorVersion: string;
  /**
   * The upstream commit an official-sample project was copied from. Absent on every template preset.
   */
  readonly upstreamCommit?: string;
}

/**
 * One of the values of the `Mode` object.
 */
export type Mode = (typeof Mode)[keyof typeof Mode];

export interface PackageJson {
  readonly description?: string;
  readonly name?: string;
  readonly scripts?: Record<string, string>;
  readonly version?: string;
}

/**
 * The {@link Answers} keys whose answer is a string -- every question, plus the free-text answers.
 *
 * Excludes `currentYear`, the one numeric field, so an answer-space dimension cannot be declared against
 * a key it could not write a `settingValue` into.
 */
export type StringAnswerKey = StringKeyMap[keyof Answers];

type StringKeyMap = { [Key in keyof Answers]: Answers[Key] extends string ? Key : never };

/**
 * The PascalCase stem of the plugin's class names (`<Short>Plugin`, `<Short>SettingTab`), derived from the id.
 *
 * Derived at render time and never stored as an answer, so no caller can set it apart from `pluginId` and it
 * cannot go stale when `pluginId` is re-answered on an update.
 */
export function getPluginShortName(pluginId: string): string {
  return pluginId.split('-').map((word) => (word[0] ?? '').toUpperCase() + word.slice(1)).join('');
}

/**
 * The language of the code block the `demo` preset's sample processor renders: the plugin's name in kebab-case, then
 * `code-block`.
 *
 * A language is global to the vault, and Obsidian refuses a second processor for one, so a fixed name would make any two
 * generated plugins clash. It is built from the name rather than the id, because the name is what users know a plugin by.
 * A capital inside a word starts no new word: `CodeScript Toolkit` gives `codescript-toolkit-code-block`. The id stands in
 * for a name with no letter or digit, which the Community directory's character set allows.
 */
export function getSampleCodeBlockLanguage(answers: Pick<Answers, 'pluginId' | 'pluginName'>): string {
  const words = answers.pluginName.toLowerCase().match(/[a-z0-9]+/g) ?? [answers.pluginId];
  return [...words, 'code-block'].join('-');
}
