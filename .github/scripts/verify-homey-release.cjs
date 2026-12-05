'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function verifyRelease({ GITHUB_REF, GITHUB_SHA, RELEASE_TAG, RELEASE_SHA }) {
  if (GITHUB_REF !== 'refs/heads/main') throw new Error('Dispatch from main.');
  if (!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(RELEASE_TAG)) throw new Error('Expected a vX.Y.Z release tag.');
  if (![GITHUB_SHA, RELEASE_SHA].every((sha) => /^[0-9a-f]{40}$/.test(sha))) throw new Error('Expected full commit SHAs.');

  const tag = 'refs/tags/' + RELEASE_TAG;
  if (git('cat-file', '-t', tag) !== 'tag') throw new Error('Expected an annotated release tag.');
  if (git('rev-parse', tag + '^{commit}') !== RELEASE_SHA) throw new Error('Tag and expected release commit differ.');
  const history = git('rev-list', '--first-parent', GITHUB_SHA).split('\n');
  if (!history.includes(RELEASE_SHA)) throw new Error('Release commit is outside main first-parent history.');

  const version = RELEASE_TAG.slice(1);
  const read = (file) => JSON.parse(git('show', RELEASE_SHA + ':' + file));
  for (const file of ['package.json', 'package-lock.json', '.homeycompose/app.json', 'app.json']) {
    if (read(file).version !== version) throw new Error('Release version differs in ' + file);
  }
  if (!Object.hasOwn(read('.homeychangelog.json'), version)) throw new Error('Missing release changelog.');
  return RELEASE_SHA;
}

if (require.main === module) {
  const sha = verifyRelease(process.env);
  console.log('Verified ' + process.env.RELEASE_TAG + ' at ' + sha);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'sha=' + sha + '\n');
}
