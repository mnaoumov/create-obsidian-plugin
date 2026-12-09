import type { Answers } from '../../answers/answers.ts';
import type { TemplateBuilder } from '../../template-builder.ts';

import { FeatureOption } from '../../feature-option.ts';
import { configureDemoVault } from './demo-vault.ts';
import { configureDependencyCheck } from './dependency-check.ts';

export class Demo extends FeatureOption {
  public constructor() {
    super({ promptHint: 'All features enabled for demonstration', promptLabel: 'Demo', settingValue: 'demo' });
  }

  public override configure(builder: TemplateBuilder, answers: Answers): void {
    builder
      .addPackage('@tsconfig/strictest')
      .addPackage('moment')
      .addDepcheckIgnore('moment', 'imported through `obsidian` rather than directly, and the typings of `obsidian` resolve it by name.')
      // The runtime library the emitted plugin code imports, and the two toolkits every scripts/*.ts
      // Wraps: the Obsidian one for the build, lint, version and demo-vault tooling, the generic one for
      // The CLI wrapper, the gate and the remaining runners.
      .addPackage('@mnaoumov/obsidian-lib')
      // `plugin.ts` and the settings component import its async, debug and type helpers.
      .addPackage('@mnaoumov/typescript-lib')
      .addPackage('@mnaoumov/obsidian-dev-toolkit')
      .addPackage('@mnaoumov/typescript-dev-toolkit')
      // Not a testing dependency here, despite the name. obsidian-dev-toolkit's esbuild bundler
      // STATICALLY imports it from its copy-to-obsidian-plugins-folder plugin, so a preset built on
      // The toolkit cannot run its own build without it. It used to be added only alongside
      // Vitest, which left every such preset on any other test runner dying at
      // "Cannot find module 'obsidian-integration-testing'" -- and the toolkit declares it as an
      // Optional peer, which is exactly what makes npm leave it out without a word.
      .addPackage('obsidian-integration-testing')
      .addScript('dev')
      .addScript('build')
      .addScript('build:clean')
      .addScript('build:compile')
      .addScript('check')
      // Rebuilds main.js from a clean checkout of HEAD and compares it byte for byte with the working tree's build,
      // Which is what the Community directory's reproducibility review asks of a release.
      .addScript('check:reproducible')
      // The over-exposure linter from typescript-dev-toolkit, which every plugin compared here runs. It reports
      // Members exported more widely than anything imports them, so it needs no configuration here.
      .addScript('find-overexposed')
      .addScript('find-overexposed:fix')
      .addScript('release', 'jiti scripts/version.ts')
      // The release preflight's checks, reachable before committing. typescript-dev-toolkit's `gate()` requires only
      // `build`, which this preset always registers, and skips every other check the project has no script for.
      .addScript('gate')
      .addFiles([
        // Not gated on the answers either: the shared ESLint config's `obsidianmd/validate-license` compares
        // The LICENSE year with the current one, so without this bump every project turns red on 1 January.
        '.github/workflows/update-license-year.yml',
        'scripts/build.ts',
        'scripts/build-clean.ts',
        'scripts/build-compile.ts',
        'scripts/check.ts',
        'scripts/check-reproducible.ts',
        'scripts/find-overexposed.ts',
        'scripts/find-overexposed-fix.ts',
        'scripts/dev.ts',
        'scripts/gate.ts',
        'scripts/version.ts',
        'src/modals/sample-form-modal.ts',
        'src/modals/sample-suggest-modal.ts',
        'src/plugin-settings.ts',
        'src/plugin-settings-component.ts',
        'src/plugin-settings-tab.ts',
        'src/views/sample-view.ts'
      ])
      .addPartial('framework');
    configureDemoVault(builder);
    configureDependencyCheck(builder);

    // This attests the assets of a release `npm run release` published, and every plugin compared here ships it.
    // `ci-and-release` publishes from a tag push with obsidian-dev-toolkit's release workflow instead, which attests
    // Its own assets.
    if (answers.gitHubActions !== 'ci-and-release') {
      builder.addFiles(['.github/workflows/attest-release-assets.yml']);
    }
  }
}
