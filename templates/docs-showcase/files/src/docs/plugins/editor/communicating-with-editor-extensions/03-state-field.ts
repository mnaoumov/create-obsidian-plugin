// Docs: Communicating with editor extensions > State field
// https://docs.obsidian.md/Plugins/Editor/Communicating+with+editor+extensions#State+field
// Source: https://github.com/obsidianmd/obsidian-developer-docs/blob/663ebfc61060c22e85e0af12e681f63aa74b99bd/en/Plugins/Editor/Communicating%20with%20editor%20extensions.md?plain=1#L40
// The code block is licensed under 0BSD (code examples of obsidianmd/obsidian-developer-docs, Copyright (C) 2020-2026 Dynalist Inc.).
// The code block is upstream's, as the docs show it. create-obsidian-plugin generated the rest: the imports it
// leaves out, the exports later blocks on the page take, and the `run(context)` host the command calls.

import type { DocsContext, DocsThis } from '../../../host.ts';
import { EditorView } from '@codemirror/view';

async function snippet(this: DocsThis, context: DocsContext) {
  {
    this.addCommand({
    	id: 'example-editor-command',
    	name: 'Example editor command',
    	editorCallback: (editor, view) => {
    		// @ts-expect-error, not typed
    		const editorView = view.editor.cm as EditorView;

    		editorView.dispatch({
    			effects: [
    				// ...
    			],
    		});
    	},
    });
  }
}

export async function run(context: DocsContext): Promise<void> {
  await context.showResult(await snippet.call(context.thisValue(), context));
}
