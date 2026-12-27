import {
  describe,
  expect,
  it
} from 'vitest';

import {
  Dependency,
  TemplateBuilder
} from './template-builder.ts';

describe('Dependency', () => {
  it('leaves the version unset so it can be resolved', () => {
    const dependency = new Dependency('foo');
    expect(dependency.packageName).toBe('foo');
    // `null` is what routes the package through the pin table and then the registry; a default spec here
    // Would silently win over both.
    expect(dependency.version).toBeNull();
  });

  it('accepts explicit version', () => {
    const dependency = new Dependency('foo', '1.2.3');
    expect(dependency.version).toBe('1.2.3');
  });
});

describe('TemplateBuilder', () => {
  describe('addPackage', () => {
    it('adds a dependency', () => {
      const builder = new TemplateBuilder();
      builder.addPackage('foo');
      expect(builder.dependencies).toEqual([new Dependency('foo')]);
    });

    it('deduplicates by package name, last one wins', () => {
      const builder = new TemplateBuilder();
      builder.addPackage('foo', '1.0.0');
      builder.addPackage('foo', '2.0.0');
      expect(builder.dependencies).toHaveLength(1);
      expect(builder.dependencies[0]?.version).toBe('2.0.0');
    });

    it('sorts dependencies alphabetically', () => {
      const builder = new TemplateBuilder();
      builder.addPackage('zlib');
      builder.addPackage('alpha');
      builder.addPackage('middle');
      expect(builder.dependencies.map((d) => d.packageName)).toEqual(['alpha', 'middle', 'zlib']);
    });

    it('is chainable', () => {
      const builder = new TemplateBuilder();
      const result = builder.addPackage('foo');
      expect(result).toBe(builder);
    });
  });

  describe('addFiles', () => {
    it('adds files to templateFiles', () => {
      const builder = new TemplateBuilder();
      builder.addFiles(['a.ts', 'b.ts']);
      expect([...builder.templateFiles]).toEqual(['a.ts', 'b.ts']);
    });

    it('deduplicates files', () => {
      const builder = new TemplateBuilder();
      builder.addFiles(['a.ts']);
      builder.addFiles(['a.ts', 'b.ts']);
      expect([...builder.templateFiles]).toEqual(['a.ts', 'b.ts']);
    });

    it('is chainable', () => {
      const builder = new TemplateBuilder();
      const result = builder.addFiles(['a.ts']);
      expect(result).toBe(builder);
    });
  });

  describe('addPartial', () => {
    it('adds a partial name', () => {
      const builder = new TemplateBuilder();
      builder.addPartial('svelte');
      expect(builder.partials.has('svelte')).toBe(true);
    });

    it('deduplicates partials', () => {
      const builder = new TemplateBuilder();
      builder.addPartial('svelte');
      builder.addPartial('svelte');
      expect(builder.partials.size).toBe(1);
    });

    // A partial's template files are recognized by a kebab-case tail after the last `_`, so a name of any
    // Other shape would have its files read as plain templates and never composed in.
    it.each(['bug_report', 'report.yml', 'Svelte', 'has@vault', ''])('refuses the non-kebab-case name %j', (name) => {
      expect(() => new TemplateBuilder().addPartial(name)).toThrow(/not kebab-case/);
    });

    it('is chainable', () => {
      const builder = new TemplateBuilder();
      const result = builder.addPartial('foo');
      expect(result).toBe(builder);
    });
  });

  describe('addScript', () => {
    it('generates default command from name', () => {
      const builder = new TemplateBuilder();
      builder.addScript('test:e2e');
      expect(builder.scripts['test:e2e']).toBe('node scripts/test-e2e.ts');
    });

    it('replaces colons with hyphens in default command', () => {
      const builder = new TemplateBuilder();
      builder.addScript('lint:md:fix');
      expect(builder.scripts['lint:md:fix']).toBe('node scripts/lint-md-fix.ts');
    });

    it('handles simple names without colons', () => {
      const builder = new TemplateBuilder();
      builder.addScript('build');
      expect(builder.scripts['build']).toBe('node scripts/build.ts');
    });

    it('accepts explicit command override', () => {
      const builder = new TemplateBuilder();
      builder.addScript('custom', 'node custom.js');
      expect(builder.scripts['custom']).toBe('node custom.js');
    });

    it('is chainable', () => {
      const builder = new TemplateBuilder();
      const result = builder.addScript('test');
      expect(result).toBe(builder);
    });
  });

  describe('addCoverageExclude', () => {
    it('derives the vitest glob and the anchored jest pattern of a file and a directory, sorted by path', () => {
      const builder = new TemplateBuilder();
      builder.addCoverageExclude('src/views/a-view.ts', 'file').addCoverageExclude('src/docs/', 'dir');
      expect(builder.coverageExcludes).toEqual([
        { glob: 'src/docs/**', jestPattern: '<rootDir>/src/docs/', path: 'src/docs/', reason: 'dir' },
        { glob: 'src/views/a-view.ts', jestPattern: String.raw`<rootDir>/src/views/a-view\.ts$`, path: 'src/views/a-view.ts', reason: 'file' }
      ]);
    });
  });

  describe('addDepcheckIgnore', () => {
    it('records the package with its reason', () => {
      const builder = new TemplateBuilder();
      builder.addDepcheckIgnore('czg', 'run as a CLI.');
      expect(builder.depcheckIgnores).toEqual([{ packageName: 'czg', reason: 'run as a CLI.' }]);
    });

    it('deduplicates by package name, last reason wins', () => {
      const builder = new TemplateBuilder();
      builder.addDepcheckIgnore('czg', 'first').addDepcheckIgnore('czg', 'second');
      expect(builder.depcheckIgnores).toEqual([{ packageName: 'czg', reason: 'second' }]);
    });

    it('sorts by package name', () => {
      const builder = new TemplateBuilder();
      builder.addDepcheckIgnore('husky', 'h').addDepcheckIgnore('@biomejs/biome', 'b').addDepcheckIgnore('czg', 'c');
      expect(builder.depcheckIgnores.map((entry) => entry.packageName)).toEqual(['@biomejs/biome', 'czg', 'husky']);
    });
  });

  describe('getters return copies', () => {
    it('templateFiles returns a new Set', () => {
      const builder = new TemplateBuilder();
      builder.addFiles(['a.ts']);
      const files1 = builder.templateFiles;
      const files2 = builder.templateFiles;
      expect(files1).not.toBe(files2);
      expect(files1).toEqual(files2);
    });

    it('partials returns a new Set', () => {
      const builder = new TemplateBuilder();
      builder.addPartial('foo');
      const p1 = builder.partials;
      const p2 = builder.partials;
      expect(p1).not.toBe(p2);
      expect(p1).toEqual(p2);
    });

    it('scripts returns a new object', () => {
      const builder = new TemplateBuilder();
      builder.addScript('test');
      const s1 = builder.scripts;
      const s2 = builder.scripts;
      expect(s1).not.toBe(s2);
      expect(s1).toEqual(s2);
    });

    it('dependencies returns a new array', () => {
      const builder = new TemplateBuilder();
      builder.addPackage('foo');
      const d1 = builder.dependencies;
      const d2 = builder.dependencies;
      expect(d1).not.toBe(d2);
      expect(d1).toEqual(d2);
    });
  });
});
