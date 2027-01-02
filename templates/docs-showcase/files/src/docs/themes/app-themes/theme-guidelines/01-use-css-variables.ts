// Docs: Theme guidelines > Use CSS variables
// https://docs.obsidian.md/Themes/App+themes/Theme+guidelines#Use+CSS+variables
// Source: https://github.com/obsidianmd/obsidian-developer-docs/blob/cf4de82a8744f4105f93f00e007988d3b1de2e53/en/Themes/App%20themes/Theme%20guidelines.md?plain=1#L14
// The code block is licensed under 0BSD (code examples of obsidianmd/obsidian-developer-docs, Copyright (C) 2020-2026 Dynalist Inc.).
// The code block is upstream's, as the docs show it. create-obsidian-plugin generated the rest: the imports it
// leaves out, the exports later blocks on the page take, and the `run(context)` host the command calls.

import type { DocsContext } from '../../../host.ts';

const css = ":root {\n  --input-focus-border-color: Highlight;\n}\n\nbody {\n  --font-text-size: 18px;\n}\n\n.theme-light {\n  --background-primary: white;\n}\n\n.theme-dark {\n  --background-primary: black;\n}";

export async function run(context: DocsContext): Promise<void> {
  await context.toggleCss(css);
}
