'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('package and Homey manifests share one version', () => {
  const pkg = require('../package.json');
  const compose = require('../.homeycompose/app.json');
  assert.equal(pkg.version, compose.version);
});

test('GitHub Actions are pinned to immutable commit SHAs', () => {
  const dir = path.join(__dirname, '..', '.github', 'workflows');
  for (const name of fs.readdirSync(dir)) {
    const body = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const match of body.matchAll(/uses:\s*[^\s@]+@([^\s#]+)/g)) {
      assert.match(match[1], /^[a-f0-9]{40}$/, `${name} contains mutable action reference ${match[0]}`);
    }
  }
});

test('CI audits the full development toolchain separately from the production release gate', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(workflow, /run: npm audit --omit=dev/);
  assert.match(workflow, /name: Audit development toolchain\s+run: npm audit\s/);
});

test('Homey release gates use the pinned official CLI without Docker Hub wrappers', () => {
  for (const name of ['homey-app-validate.yml', 'homey-app-version.yml', 'homey-app-publish.yml']) {
    const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', name), 'utf8');
    assert.match(workflow, /npm exec --yes --package=homey@4\.3\.1 -- homey app validate --level publish/);
    assert.doesNotMatch(workflow, /uses: athombv\/github-action-homey-app-/);
    assert.match(workflow, /node-version: 22/);
  }
  const version = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'homey-app-version.yml'), 'utf8');
  assert.match(version, /homey app version "\$VERSION_INCREMENT" --changelog "\$CHANGELOG"/);
  const publish = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'homey-app-publish.yml'), 'utf8');
  assert.match(publish, /homey app publish/);
  assert.match(publish, /HOMEY_HEADLESS: '1'/);
  assert.match(publish, /HOMEY_PAT: \$\{\{ secrets\.HOMEY_PUBLISH_TOKEN \}\}/);
  assert.doesNotMatch(publish, /echo.*HOMEY_PAT|console\.log.*HOMEY_PAT/);
});

test('version automation opens a validated release PR instead of pushing main', () => {
  const workflow = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'homey-app-version.yml'),
    'utf8',
  );
  assert.match(workflow, /gh pr create/);
  assert.match(workflow, /statuses\/\$\{RELEASE_SHA\}/);
  assert.doesNotMatch(workflow, /git push origin HEAD --tags/);
  assert.doesNotMatch(workflow, /gh release create/);
});

test('post-merge release automation creates annotated tags', () => {
  const workflow = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'homey-app-release.yml'),
    'utf8',
  );
  assert.match(workflow, /branches:\s*\n\s*- main/);
  assert.match(workflow, /git tag -a/);
  assert.match(workflow, /gh release create/);
});

test('Homey publish is opt-in and isolated from validation', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/homey-app-publish.yml'), 'utf8');
  const [validation, deployment] = workflow.split('\n  publish:\n');
  assert.match(validation, /publish:\s+[\s\S]*?type: boolean\s+default: false/);
  assert.doesNotMatch(validation, /secrets\.|environment: homey-publish|homey app publish/);
  assert.match(deployment, /needs: validate/);
  assert.match(deployment, /inputs\.publish && github\.ref == 'refs\/heads\/main'/);
  assert.match(deployment, /environment: homey-publish/);
  assert.match(deployment, /ref: \$\{\{ needs\.validate\.outputs\.sha \}\}/);
});

test('release verification accepts the reviewed commit and rejects mismatched provenance', (t) => {
  const { execFileSync, spawnSync } = require('node:child_process');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'homey-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Release test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  fs.mkdirSync(path.join(dir, '.homeycompose'));
  for (const file of ['package.json', 'package-lock.json', 'app.json', '.homeycompose/app.json']) {
    fs.writeFileSync(path.join(dir, file), '{"version":"1.2.3"}');
  }
  fs.writeFileSync(path.join(dir, '.homeychangelog.json'), '{"1.2.3":{"en":"Release"}}');
  git('add', '.');
  git('commit', '--quiet', '-m', 'Release');
  const mainSha = git('rev-parse', 'HEAD');
  git('tag', '-a', 'v1.2.3', '-m', 'Release');
  git('tag', 'v1.2.4');
  git('tag', '-a', 'v1.2.5', '-m', 'Wrong version');
  git('switch', '--quiet', '-c', 'feature');
  git('commit', '--quiet', '--allow-empty', '-m', 'Outside main');
  const sideSha = git('rev-parse', 'HEAD');
  git('tag', '-a', 'v1.2.6', '-m', 'Outside main');

  const script = path.join(__dirname, '../.github/scripts/verify-homey-release.cjs');
  const check = (overrides = {}) => spawnSync(process.execPath, [script], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      GITHUB_REF: 'refs/heads/main',
      GITHUB_SHA: mainSha,
      RELEASE_TAG: 'v1.2.3',
      RELEASE_SHA: mainSha,
      ...overrides,
    },
  });
  assert.equal(check().status, 0);
  for (const [overrides, reason] of [
    [{ GITHUB_REF: 'refs/heads/feature' }, /Dispatch from main/],
    [{ GITHUB_REF: 'refs/tags/v1.2.3' }, /Dispatch from main/],
    [{ RELEASE_TAG: 'v1.2.4' }, /annotated release tag/],
    [{ RELEASE_SHA: sideSha }, /commit differ/],
    [{ RELEASE_TAG: 'v1.2.6', RELEASE_SHA: sideSha }, /outside main/],
    [{ RELEASE_TAG: 'v1.2.5' }, /version differs/],
  ]) {
    const result = check(overrides);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, reason);
  }
});
