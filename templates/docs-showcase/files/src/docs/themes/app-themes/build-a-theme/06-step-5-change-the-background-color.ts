// Docs: Build a theme > Step 5: Change the background color
// https://docs.obsidian.md/Themes/App+themes/Build+a+theme#Step+5%3A+Change+the+background+color
// Source: https://github.com/obsidianmd/obsidian-developer-docs/blob/663ebfc61060c22e85e0af12e681f63aa74b99bd/en/Themes/App%20themes/Build%20a%20theme.md?plain=1#L97
// The code block is licensed under 0BSD (code examples of obsidianmd/obsidian-developer-docs, Copyright (C) 2020-2026 Dynalist Inc.).
// The code block is upstream's, as the docs show it. create-obsidian-plugin generated the rest: the imports it
// leaves out, the exports later blocks on the page take, and the `run(context)` host the command calls.

import type { DocsContext } from '../../../host.ts';

const css = ".theme-dark {\n  --background-primary: #18004F;\n  --background-secondary: #220070;\n}\n\n.theme-light {\n  --background-primary: #ECE4FF;\n  --background-secondary: #D9C9FF;\n}";

export async function run(context: DocsContext): Promise<void> {
  await context.toggleCss(css);
}
