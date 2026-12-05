// Docs: Anatomy of a plugin
// https://docs.obsidian.md/Plugins/Getting+started/Anatomy+of+a+plugin
// Source: https://github.com/obsidianmd/obsidian-developer-docs/blob/663ebfc61060c22e85e0af12e681f63aa74b99bd/en/Plugins/Getting%20started/Anatomy%20of%20a%20plugin.md?plain=1#L6
// The code block is licensed under 0BSD (code examples of obsidianmd/obsidian-developer-docs, Copyright (C) 2020-2026 Dynalist Inc.).
// The code block is upstream's, as the docs show it. create-obsidian-plugin generated the rest: the imports it
// leaves out, the exports later blocks on the page take, and the `run(context)` host the command calls.

import type { DocsContext } from '../../../host.ts';
import { Plugin } from 'obsidian';

export default class ExamplePlugin extends Plugin {
  async onload() {
    // Configure resources needed by the plugin.
  }
  onunload() {
    // Release any resources configured by the plugin.
  }
}

export async function run(context: DocsContext): Promise<void> {
  await context.toggleChildPlugin(ExamplePlugin);
}
