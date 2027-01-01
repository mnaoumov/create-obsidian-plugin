import type { Linter } from 'eslint';

import { defineEslintConfigs } from '@mnaoumov/typescript-dev-toolkit/linters/eslint-config';
import { noRestrictedSyntaxRuleEntries } from '@mnaoumov/typescript-dev-toolkit/linters/eslint-no-restricted-syntax';
import { globalIgnores } from 'eslint/config';

export const eslintConfigs = defineEslintConfigs({
  customConfigs(context): Linter.Config[] {
    return [
      globalIgnores([
        '**/*.cjs',
        '**/*.js',
        '**/*.mjs',
        // The templates belong to the generated project, which lints them with its own config.
        'templates/**'
      ]),
      {
        files: context.allFiles(),
        rules: {
          'no-restricted-syntax': [
            'error',
            ...noRestrictedSyntaxRuleEntries,
            {
              message: 'Avoid dynamic import(). Use static imports instead. Only use dynamic imports for deferred/conditional loading.',
              selector: 'ImportExpression'
            }
          ],
          // The dprint formatter orders by the imported name, so a keyword alias such as `symbol as $symbol` stays put.
          'perfectionist/sort-named-imports': ['error', { ignoreAlias: true, order: 'asc', type: 'alphabetical' }],
          // Same prefixes as the shared config, plus the verbs this package's predicates start with. Here `check` starts a
          // verification step, which returns its violations rather than a boolean, so it is not a predicate prefix.
          'unicorn/consistent-boolean-name': [
            'error',
            {
              prefixes: {
                allows: true,
                asks: true,
                check: false,
                conflicts: true,
                contains: true,
                does: true,
                exists: true,
                includes: true,
                matches: true,
                must: true,
                needs: true,
                reads: true,
                ships: true,
                supports: true,
                uses: true
              }
            }
          ]
        }
      },
      {
        // The package is a command-line program, so its source runs only in Node and ends the process itself.
        files: context.sourceFiles,
        rules: {
          'import-x/no-nodejs-modules': 'off',
          'unicorn/no-process-exit': 'off'
        }
      },
      {
        // The shared config forbids a dev dependency in the source of a published package, from the release after
        // 19.0.1. Only the repository's own scripts and tests load these three: the build bundles `src/main.ts`, which
        // reaches none of them. Other files of the same folders do ship, so list a file here and never its folder.
        files: [
          'src/docs-showcase/wrap-snippet.ts',
          'src/verification/plugin-drift-checks.ts',
          'src/verification/render-checks.ts'
        ],
        rules: {
          'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }]
        }
      }
    ];
  },
  // The same floor as `devEngines` in `package.json`, a field `eslint-plugin-n` does not read.
  minimumNodeVersion: '>=24.12.0'
});
