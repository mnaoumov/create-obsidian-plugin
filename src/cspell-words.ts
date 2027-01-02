import type { Answers } from './answers/answers.ts';

import { getPluginShortName } from './answers/answers.ts';

/**
 * The default `minWordLength` of cspell, below which it checks no word.
 */
const CSPELL_MIN_WORD_LENGTH = 4;

/**
 * A run of capitals that cspell checks as one word. As in cspell's own camel case split, the last capital before a small
 * letter starts the next word (`ABCDTool` is `ABCD` and `Tool`), unless the small letters are one of the suffixes cspell
 * strips from a run (`ABCDs`).
 *
 * cspell:ignore ings ning
 */
const CSPELL_CAPITAL_RUN = /\p{Lu}+(?=(?:s|ing|ies|es|ings|ed|ning)?(?!\p{Ll}))/gu;

/**
 * The words the templates write that no cspell dictionary holds. One list for every answer: a word no file of a project
 * uses costs nothing, and a missing one fails the project's own spellcheck.
 */
const TEMPLATE_WORDS = [
  'Invocables',
  'assemblyscript',
  'autoprefixer',
  'biomejs',
  'churny',
  'codicon',
  'codemirror',
  'codescript',
  'collab',
  'commitlint',
  'creatordate',
  'dblclick',
  'deepmerge',
  'domutils',
  'dprint',
  'edgedriver',
  'eresolve',
  'esbuild',
  'frontmatter',
  'geckodriver',
  'ghsa',
  'hotreload',
  'inlines',
  'katex',
  'lezer',
  'liberapay',
  'linkinator',
  'lintstagedrc',
  'lmdb',
  'lucide',
  'markdownlint',
  'minimatch',
  'mischnic',
  'msgpackr',
  'nvmrc',
  'obsidianmd',
  'onload',
  'onunload',
  'parcelrc',
  'postcss',
  'preact',
  'rescanning',
  'smol',
  'softprops',
  'svelte',
  'tailwindcss',
  'tidelift',
  'toolkits',
  'tsbuildinfo',
  'tseslint',
  'tslib',
  'typesafe',
  'unrs',
  'untracked',
  'unvalidated',
  'vitest',
  'wabt',
  'wasm',
  'wdio',
  'wikilinks'
];

/**
 * The `words` of the emitted `cspell.json`: the ones that come from the answers, then the ones the templates write.
 *
 * cspell compares words case-insensitively, so each word is listed once.
 */
export function getCspellWords(answers: Answers): string[] {
  const words = [...getIdentityWords(answers), ...TEMPLATE_WORDS];
  return words.filter((word, index) => words.findIndex((other) => other.toLowerCase() === word.toLowerCase()) === index);
}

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
 * The class names join the id's one-letter parts into a run of capitals, which cspell checks as a word of its own, so each
 * run is there too.
 */
function getIdentityWords(answers: Answers): string[] {
  const nameWords = answers.authorName.split(/[^\p{L}\p{M}']+/u)
    .map((word) => word.replaceAll(/^'+|'+$/gu, ''));
  const coinedWords = [answers.pluginName, answers.pluginId, answers.fundingUsername]
    .flatMap((answer) => answer.toLowerCase().match(/\p{L}+/gu) ?? []);
  const capitalRuns = (getPluginShortName(answers.pluginId).match(CSPELL_CAPITAL_RUN) ?? []).map((run) => run.toLowerCase());
  const checkedWords = [...nameWords, ...coinedWords, ...capitalRuns].filter((word) => word.length >= CSPELL_MIN_WORD_LENGTH);
  return [answers.authorGitHubName, 'mnaoumov', ...checkedWords];
}
