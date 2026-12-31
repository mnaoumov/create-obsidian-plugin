import type { TemplateBuilder } from '../../template-builder.ts';

/**
 * The packages in a framework project's tree whose install script npm blocks, each with why it is denied.
 *
 * `typescript-dev-toolkit`'s dependency check fails on every `npm warn` a clean install prints, and npm 11+ warns
 * about each install script that `allowScripts` does not cover. Each of these works from a prebuilt binary, its
 * own or its platform package's, so its script is denied rather than approved, as in the toolkits themselves.
 */
export const DENIED_INSTALL_SCRIPTS: ReadonlyMap<string, string> = new Map([
  ['@parcel/watcher', 'falls back to a source build; the prebuilt @parcel/watcher-<platform> package is used'],
  ['@swc/core', 'checks that the prebuilt @swc/core-<platform> package loads'],
  ['classic-level', 'falls back to a source build; the prebuilt binary the package ships is used'],
  ['dprint', 'downloads the binary the @dprint/<platform> package already ships'],
  ['edgedriver', 'downloads Microsoft Edge WebDriver, which only a browser test needs'],
  ['esbuild', 'verifies the binary the @esbuild/<platform> package already ships'],
  ['geckodriver', 'downloads the Firefox WebDriver, which only a browser test needs'],
  ['lmdb', 'falls back to a source build; the prebuilt @lmdb/lmdb-<platform> package is used'],
  ['msgpackr-extract', 'falls back to a source build; the prebuilt @msgpackr-extract/msgpackr-extract-<platform> package is used'],
  ['unrs-resolver', 'falls back to a source build; the prebuilt @unrs/resolver-binding-<platform> package is used']
]);

/**
 * Opts a framework project in to `typescript-dev-toolkit`'s dependency check.
 *
 * The `check:dependencies` script is what turns the check on: `gate()` runs it first when the project defines it, and
 * then runs every later step under `--throw-deprecation`. `dependency-check-exceptions.json` carries the advisories
 * with no patched release, and `allowScripts` the install scripts the tree never needs.
 *
 * @param builder - The template builder.
 */
export function configureDependencyCheck(builder: TemplateBuilder): void {
  builder
    .addScript('check:dependencies')
    .addFiles([
      'dependency-check-exceptions.json',
      'scripts/check-dependencies.ts'
    ]);

  for (const packageName of DENIED_INSTALL_SCRIPTS.keys()) {
    builder.addAllowScript(packageName, false);
  }
}
