// Docs: Decorations > Providing decorations > Widgets
// https://docs.obsidian.md/Plugins/Editor/Decorations#Widgets
// Source: https://github.com/obsidianmd/obsidian-developer-docs/blob/cf4de82a8744f4105f93f00e007988d3b1de2e53/en/Plugins/Editor/Decorations.md?plain=1#L63
// The code block is licensed under 0BSD (code examples of obsidianmd/obsidian-developer-docs, Copyright (C) 2020-2026 Dynalist Inc.).
// The code block is upstream's, as the docs show it. create-obsidian-plugin generated the rest: the imports it
// leaves out, the exports later blocks on the page take, and the `run(context)` host the command calls.

import type { DocsContext } from '../../../host.ts';
import { EditorView, WidgetType } from '@codemirror/view';

export class EmojiWidget extends WidgetType {
  toDOM(view: EditorView): HTMLElement {
    const div = document.createElement('span');

    div.innerText = '👉';

    return div;
  }
}

export async function run(context: DocsContext): Promise<void> {
  context.report("Declares EmojiWidget. It compiles against the API, and there is nothing in it to run on its own.");
}
