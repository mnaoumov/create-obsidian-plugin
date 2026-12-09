// Docs: Plugin guidelines > Styling > No hardcoded styling
// https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines#No+hardcoded+styling
// Source: https://github.com/obsidianmd/obsidian-developer-docs/blob/663ebfc61060c22e85e0af12e681f63aa74b99bd/en/Plugins/Releasing/Plugin%20guidelines.md?plain=1#L318
// The code block is licensed under 0BSD (code examples of obsidianmd/obsidian-developer-docs, Copyright (C) 2020-2026 Dynalist Inc.).
// The code block is upstream's, as the docs show it. create-obsidian-plugin generated the rest: the imports it
// leaves out, the exports later blocks on the page take, and the `run(context)` host the command calls.

import type { DocsContext } from '../../../host.ts';

async function snippet(context: DocsContext) {
  const containerEl = context.getContainerEl();
  {
    const el = containerEl.createDiv();
    el.style.color = 'white';
    el.style.backgroundColor = 'red';
  }
}

export async function run(context: DocsContext): Promise<void> {
  await context.showResult(await snippet(context));
}
