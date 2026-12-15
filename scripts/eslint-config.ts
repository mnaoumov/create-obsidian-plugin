import type { Linter } from 'eslint';

import commentsConfigs from '@eslint-community/eslint-plugin-eslint-comments/configs';
import eslint from '@eslint/js';
import { inHouseEslintPlugin } from '@mnaoumov/typescript-dev-toolkit/linters/eslint-rules/in-house-plugin';
// eslint-disable-next-line import-x/no-rename-default -- The default export name `plugin` is too generic.
import stylistic from '@stylistic/eslint-plugin';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { flatConfigs as eslintPluginImportXFlatConfigs } from 'eslint-plugin-import-x';
import { configs as perfectionistConfigs } from 'eslint-plugin-perfectionist';
import {
  defineConfig,
  globalIgnores
} from 'eslint/config';
import globals from 'globals';
// eslint-disable-next-line import-x/no-rename-default -- The default export name `_default` is too generic.
import tseslint from 'typescript-eslint';

const typeScriptFiles = [
  'src/**/*.ts',
  'scripts/**/*.ts',
  'eslint.config.mts',
  'commitlint.config.ts',
  'vitest.config.ts'
];

export function createEslintConfig(tsconfigRootDir: string): Linter.Config[] {
  return defineConfig(
    globalIgnores([
      '**/*.cjs',
      '**/*.js',
      '**/*.mjs',
      'dist/**',
      'templates/**'
    ]),
    {
      files: typeScriptFiles,
      plugins: { 'typescript-dev-toolkit': inHouseEslintPlugin },
      rules: {
        'typescript-dev-toolkit/no-child-process-shell': 'error',
        'typescript-dev-toolkit/no-keyword-identifiers': 'error',
        'typescript-dev-toolkit/no-top-level-global': 'error',
        'typescript-dev-toolkit/no-undefined-return-type': 'error',
        'typescript-dev-toolkit/readonly-interface-members': 'error'
      }
    },
    ...getEslintConfigs(),
    ...getTseslintConfigs(tsconfigRootDir),
    ...getStylisticConfigs(),
    ...getImportXConfigs(),
    ...getPerfectionistConfigs(),
    ...getEslintImportResolverTypescriptConfigs(),
    ...getEslintCommentsConfigs()
  );
}

function getEslintCommentsConfigs(): Linter.Config[] {
  return defineConfig([
    {
      extends: [commentsConfigs.recommended],
      files: typeScriptFiles,
      rules: {
        '@eslint-community/eslint-comments/require-description': 'error'
      }
    }
  ]);
}

function getEslintConfigs(): Linter.Config[] {
  return defineConfig([
    {
      extends: [eslint.configs.recommended],
      files: typeScriptFiles,
      rules: {
        'accessor-pairs': 'error',
        'array-callback-return': 'error',
        'camelcase': 'error',
        'capitalized-comments': ['error', 'always', { block: { ignorePattern: 'v8' } }],
        'complexity': 'error',
        'consistent-this': 'error',
        'curly': 'error',
        'default-case': 'error',
        'default-case-last': 'error',
        'default-param-last': 'error',
        'eqeqeq': 'error',
        'func-name-matching': 'error',
        'func-names': 'error',
        'func-style': [
          'error',
          'declaration',
          {
            allowArrowFunctions: false
          }
        ],
        'grouped-accessor-pairs': [
          'error',
          'getBeforeSet'
        ],
        'guard-for-in': 'error',
        'no-alert': 'error',
        'no-array-constructor': 'error',
        'no-bitwise': 'error',
        'no-caller': 'error',
        'no-console': [
          'error',
          {
            allow: [
              'warn',
              'error'
            ]
          }
        ],
        'no-constructor-return': 'error',
        'no-div-regex': 'error',
        'no-else-return': [
          'error',
          {
            allowElseIf: false
          }
        ],
        'no-empty-function': 'error',
        'no-extend-native': 'error',
        'no-extra-bind': 'error',
        'no-extra-label': 'error',
        'no-implicit-coercion': [
          'error',
          {
            allow: [
              '!!'
            ]
          }
        ],
        'no-implied-eval': 'error',
        'no-inner-declarations': 'error',
        'no-iterator': 'error',
        'no-label-var': 'error',
        'no-labels': 'error',
        'no-lone-blocks': 'error',
        'no-lonely-if': 'error',
        'no-loop-func': 'error',
        'no-magic-numbers': [
          'error',
          {
            detectObjects: true,
            enforceConst: true,
            ignore: [
              -1,
              0,
              1
            ]
          }
        ],
        'no-multi-assign': 'error',
        'no-multi-str': 'error',
        'no-negated-condition': 'error',
        'no-nested-ternary': 'error',
        'no-new-func': 'error',
        'no-new-wrappers': 'error',
        'no-object-constructor': 'error',
        'no-octal-escape': 'error',
        'no-promise-executor-return': 'error',
        'no-proto': 'error',
        'no-restricted-syntax': [
          'error',
          {
            message: 'Do not use definite assignment assertions (!). Initialize the field or make it optional.',
            selector: 'PropertyDefinition[definite=true]'
          },
          {
            message: 'Do not use definite assignment assertions (!) on abstract fields.',
            selector: 'TSAbstractPropertyDefinition[definite=true]'
          },
          {
            message: 'Do not use anonymous inline object types in function parameters. Define a named interface instead.',
            selector: ':function > Identifier TSTypeLiteral'
          },
          {
            message: 'Do not use anonymous inline object types in function return types. Define a named interface instead.',
            selector: ':function > TSTypeAnnotation TSTypeLiteral'
          },
          {
            message: 'Do not use anonymous inline object types in interface/method signatures. Define a named interface instead.',
            selector: 'TSMethodSignature TSTypeLiteral'
          },
          {
            message: 'Do not use anonymous inline object types as type arguments. Define a named interface instead.',
            selector: 'TSTypeParameterInstantiation TSTypeLiteral'
          },
          {
            message: 'Do not use anonymous inline object types in type annotations. Define a named interface instead.',
            selector: 'TSTypeAnnotation TSTypeLiteral'
          },
          {
            message: 'Do not use anonymous inline object types in type assertions. Define a named interface instead.',
            selector: 'TSAsExpression TSTypeLiteral'
          },
          {
            message: 'Do not use double type assertions (as X as Y).',
            selector: 'TSAsExpression > TSAsExpression'
          },
          {
            message: 'Do not use _ prefix on methods or functions. The _ prefix is for unused parameters only.',
            selector: 'MethodDefinition[key.name=/^_/]:not([override=true])'
          },
          {
            message: 'Do not use _ prefix on methods or functions. The _ prefix is for unused parameters only.',
            selector: 'FunctionDeclaration[id.name=/^_/]'
          },
          {
            message: 'Do not rename imports with "Mock" in the alias. Mock classes are the canonical types — use the original name.',
            selector: 'ImportSpecifier[local.name=/Mock/]:not([imported.name=/Mock/])'
          },
          {
            message: 'Avoid dynamic import(). Use static imports instead. Only use dynamic imports for lazy/conditional loading.',
            selector: 'ImportExpression'
          },
          {
            message: 'Do not use `declare` on class properties. Initialize the property or use a regular type annotation.',
            selector: 'PropertyDefinition[declare=true]'
          }
        ],
        'no-return-assign': 'error',
        'no-script-url': 'error',
        'no-self-compare': 'error',
        'no-sequences': 'error',
        'no-shadow': 'error',
        'no-template-curly-in-string': 'error',
        'no-throw-literal': 'error',
        'no-unmodified-loop-condition': 'error',
        'no-unneeded-ternary': 'error',
        'no-unreachable-loop': 'error',
        'no-unused-expressions': 'error',
        'no-useless-assignment': 'error',
        'no-useless-call': 'error',
        'no-useless-computed-key': 'error',
        'no-useless-concat': 'error',
        'no-useless-constructor': 'error',
        'no-useless-rename': 'error',
        'no-useless-return': 'error',
        'no-var': 'error',
        'no-void': 'error',
        'object-shorthand': 'error',
        'operator-assignment': 'error',
        'prefer-arrow-callback': 'error',
        'prefer-const': 'error',
        'prefer-exponentiation-operator': 'error',
        'prefer-named-capture-group': 'error',
        'prefer-numeric-literals': 'error',
        'prefer-object-has-own': 'error',
        'prefer-object-spread': 'error',
        'prefer-promise-reject-errors': 'error',
        'prefer-regex-literals': 'error',
        'prefer-rest-params': 'error',
        'prefer-spread': 'error',
        'prefer-template': 'error',
        'radix': 'error',
        'require-atomic-updates': 'error',
        'require-await': 'error',
        'symbol-description': 'error',
        'unicode-bom': 'error',
        'vars-on-top': 'error',
        'yoda': 'error'
      }
    }
  ]);
}

function getEslintImportResolverTypescriptConfigs(): Linter.Config[] {
  return defineConfig([
    {
      settings: {
        'import-x/resolver-next': [
          createTypeScriptImportResolver({
            alwaysTryTypes: true
          })
        ]
      }
    }
  ]);
}

function getImportXConfigs(): Linter.Config[] {
  return defineConfig([
    {
      extends: [
        eslintPluginImportXFlatConfigs.recommended,
        eslintPluginImportXFlatConfigs.typescript,
        eslintPluginImportXFlatConfigs.errors,
        eslintPluginImportXFlatConfigs.warnings
      ],
      files: typeScriptFiles,
      rules: {
        'import-x/consistent-type-specifier-style': 'error',
        'import-x/extensions': ['error', 'ignorePackages'],
        'import-x/first': 'error',
        'import-x/newline-after-import': 'error',
        'import-x/no-absolute-path': 'error',
        'import-x/no-amd': 'error',
        'import-x/no-anonymous-default-export': 'error',
        'import-x/no-commonjs': 'error',
        'import-x/no-cycle': 'error',
        'import-x/no-default-export': 'error',
        'import-x/no-deprecated': 'error',
        'import-x/no-duplicates': 'error',
        'import-x/no-dynamic-require': 'error',
        'import-x/no-empty-named-blocks': 'error',
        'import-x/no-extraneous-dependencies': 'error',
        'import-x/no-import-module-exports': 'error',
        'import-x/no-mutable-exports': 'error',
        'import-x/no-named-default': 'error',
        'import-x/no-namespace': 'error',
        'import-x/no-nodejs-modules': 'error',
        'import-x/no-relative-packages': 'error',
        'import-x/no-restricted-paths': 'error',
        'import-x/no-self-import': 'error',
        'import-x/no-unassigned-import': [
          'error',
          {
            allow: [
              '**/*.css',
              '**/*.sass',
              '**/*.scss'
            ]
          }
        ],
        // Cross-module unused exports are intentionally outside this config's scope; see AGENTS.md.
        // The import-x/no-unused-modules rule is a no-op on ESLint 10 (upstream #457).
        'import-x/no-useless-path-segments': 'error',
        'import-x/no-webpack-loader-syntax': 'error'
      }
    },
    {
      files: ['scripts/**/*.ts', 'src/**/*.ts'],
      rules: {
        'import-x/no-nodejs-modules': 'off'
      }
    }
  ]);
}

function getPerfectionistConfigs(): Linter.Config[] {
  return defineConfig([{
    extends: [perfectionistConfigs['recommended-alphabetical']],
    files: typeScriptFiles,
    rules: {
      // Match dprint's ordering by the imported name, including keyword aliases.
      'perfectionist/sort-named-imports': ['error', { ignoreAlias: true }]
    }
  }]);
}

// The dprint formatter owns layout. Only the rules dprint cannot express are on here.
function getStylisticConfigs(): Linter.Config[] {
  return defineConfig([
    {
      files: typeScriptFiles,
      plugins: {
        '@stylistic': stylistic
      },
      rules: {
        // The dprint `arrowFunction.useParentheses` default, `maintain`, keeps `x => x`.
        '@stylistic/arrow-parens': ['error', 'always'],
        // The dprint formatter keeps blank lines as written and never inserts one.
        '@stylistic/lines-between-class-members': [
          'error',
          'always',
          {
            exceptAfterOverload: true,
            exceptAfterSingleLine: true
          }
        ],
        // The dprint formatter keeps a numeric literal's text, so `.5` and `2.` stay.
        '@stylistic/no-floating-decimal': 'error',
        // Not layout: it asks for parentheses that change how the expression reads, which dprint never adds.
        '@stylistic/no-mixed-operators': [
          'error',
          {
            allowSamePrecedence: true,
            groups: [
              ['==', '!=', '===', '!==', '>', '>=', '<', '<='],
              ['&&', '||'],
              ['in', 'instanceof']
            ]
          }
        ],
        // The dprint formatter replaces tab indentation but leaves a tab inside a comment.
        '@stylistic/no-tabs': 'error',
        // The dprint `quoteProps` default is `preserve`.
        '@stylistic/quote-props': ['error', 'consistent-as-needed'],
        // The dprint `quoteStyle` covers string literals only, and leaves a template literal with no substitution.
        '@stylistic/quotes': [
          'error',
          'single',
          {
            allowTemplateLiterals: 'never'
          }
        ],
        // The dprint formatter adds the space after `//` but not after `/*` or before `*/`.
        '@stylistic/spaced-comment': [
          'error',
          'always',
          {
            block: {
              balanced: true,
              exceptions: ['*'],
              markers: ['!']
            },
            line: {
              exceptions: ['/', '#'],
              markers: ['/']
            }
          }
        ]
      }
    }
  ]);
}

function getTseslintConfigs(tsconfigRootDir: string): Linter.Config[] {
  return defineConfig([
    {
      extends: [
        // eslint-disable-next-line import-x/no-named-as-default-member -- This is the standard API usage.
        ...tseslint.configs.strictTypeChecked,
        // eslint-disable-next-line import-x/no-named-as-default-member -- This is the standard API usage.
        ...tseslint.configs.stylisticTypeChecked
      ],
      files: typeScriptFiles,
      languageOptions: {
        globals: {
          ...globals.node
        },
        parserOptions: {
          ecmaFeatures: {
            jsx: true
          },
          projectService: true,
          tsconfigRootDir
        }
      },
      rules: {
        '@typescript-eslint/explicit-function-return-type': 'error',
        '@typescript-eslint/explicit-member-accessibility': 'error',
        '@typescript-eslint/no-invalid-void-type': ['error', {
          allowAsThisParameter: true
        }],
        '@typescript-eslint/no-this-alias': ['error', {
          allowedNames: [
            'that'
          ]
        }],
        '@typescript-eslint/no-unused-vars': [
          'error',
          {
            args: 'all',
            argsIgnorePattern: '^_',
            caughtErrors: 'all',
            caughtErrorsIgnorePattern: '^_',
            destructuredArrayIgnorePattern: '^_',
            ignoreRestSiblings: true,
            varsIgnorePattern: '^_'
          }
        ],
        '@typescript-eslint/prefer-readonly': 'error'
      }
    }
  ]);
}
