import type { Answers } from '../../answers/answers.ts';
import type { TemplateBuilder } from '../../template-builder.ts';

import { FeatureOption } from '../../feature-option.ts';
import { isFrameworkPreset } from '../preset/is-framework-preset.ts';

export class CiAndRelease extends FeatureOption {
  public constructor() {
    super({ promptHint: 'CI + release from the Actions tab, or from a tag push on Standalone', promptLabel: 'CI + Release', settingValue: 'ci-and-release' });
  }

  public override configure(builder: TemplateBuilder, answers: Answers): void {
    builder.addFiles([
      '.github/workflows/ci.yml',
      '.github/workflows/release.yml'
    ]);

    // On the framework presets `release.yml` calls obsidian-dev-toolkit's release workflow, which cuts a release on
    // CI from a `workflow_dispatch`. `release:ci` starts that run, follows it and closes the issues the release carries.
    if (isFrameworkPreset(answers.preset)) {
      builder
        .addScript('release:ci')
        .addFiles(['scripts/release-ci.ts'])
        .addPartial('release-on-ci');
    }
  }
}
