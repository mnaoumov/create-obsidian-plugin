// Docs: Native interface > Body classes
// https://docs.obsidian.md/Themes/App+themes/Native+interface#Body+classes
// Source: https://github.com/obsidianmd/obsidian-developer-docs/blob/663ebfc61060c22e85e0af12e681f63aa74b99bd/en/Themes/App%20themes/Native%20interface.md?plain=1#L24
// The code block is licensed under 0BSD (code examples of obsidianmd/obsidian-developer-docs, Copyright (C) 2020-2026 Dynalist Inc.).
// The code block is upstream's, as the docs show it. create-obsidian-plugin generated the rest: the imports it
// leaves out, the exports later blocks on the page take, and the `run(context)` host the command calls.

import type { DocsContext } from '../../../host.ts';

const css = "/* Only style the web navigation bar when Native interface is off */\nbody.is-phone:not(.has-native-chrome) .mobile-navbar {\n  background-color: var(--background-secondary);\n}";

export async function run(context: DocsContext): Promise<void> {
  await context.toggleCss(css);
}
