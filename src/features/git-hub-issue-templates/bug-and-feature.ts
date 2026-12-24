import type { Answers } from '../../answers/answers.ts';
import type { TemplateBuilder } from '../../template-builder.ts';

import { FeatureOption } from '../../feature-option.ts';
import { isFrameworkPreset } from '../preset/is-framework-preset.ts';

export class BugAndFeature extends FeatureOption {
  public constructor() {
    super({ promptHint: 'Bug report and feature request templates', promptLabel: 'Bug & Feature', settingValue: 'bug-and-feature' });
  }

  // The real plugins' names, underscores and all. They used to be emitted as `bug-report.yml` and
  // `feature-request.yml`, because any `_` in a basename was read as the partial marker and the render
  // Loop silently skipped both forms; `isPartialTemplatePath` now reads only a kebab-case tail as one.
  public override configure(builder: TemplateBuilder, answers: Answers): void {
    builder.addFiles([
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/config.yml',
      '.github/ISSUE_TEMPLATE/feature_request.yml'
    ]);

    // Obsidian-lib's `PluginBase` registers `Report a bug`, `Request a feature` and `Start a discussion` once the plugin
    // Names its repository. They open the forms above and the Discussions `config.yml` links, so a framework preset names
    // It exactly when those exist, and its README names the commands. `standalone` has no obsidian-lib.
    if (isFrameworkPreset(answers.preset)) {
      builder.addPartial('has-community-commands');
    }
  }
}
