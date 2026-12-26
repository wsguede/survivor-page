// Creates a GitHub release for the current commit: node tools/release.mjs
// Needs the full git history, the "gh" command, GITHUB_REPOSITORY, GITHUB_SHA and RELEASE_TAG.
// Prints the version of a build, without a release: node tools/release.mjs --version
// Needs the full git history, GITHUB_REF and GITHUB_SHA. PR_NUMBER and HEAD_SHA are optional.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// CalVer: vYYYY.MM.DD.N, where N counts the releases on that UTC day.
export function nextTag(tags, now) {
  const day = `v${now.toISOString().slice(0, 10).replaceAll('-', '.')}.`;
  const used = tags.filter(t => t.startsWith(day)).map(t => Number(t.slice(day.length))).filter(Number.isInteger);
  return day + (Math.max(0, ...used) + 1);
}

// The release a build of main will become. Other builds are named after their commit.
export function versionName({ ref, sha, pr, tags, tagsHere, now }) {
  if (ref === 'refs/heads/main') return tagsHere[0] ?? nextTag(tags, now);
  return `preview${pr ? ` of #${pr}` : ''} (${sha.slice(0, 7)})`;
}

export function releaseNotes(commits, { repo, from, to }) {
  const titles = { breaking: 'Breaking changes', feat: 'New', fix: 'Fixed', refactor: 'Reworked', docs: 'Documentation', test: 'Tests', chore: 'Maintenance', other: 'Other' };
  const groups = Object.fromEntries(Object.keys(titles).map(key => [key, []]));
  for (const { sha, subject } of commits) {
    const [, type, scope, breaking, text] = subject.match(/^(feat|fix|refactor|docs|test|chore)(?:\(([^)]+)\))?(!)?: (.+)$/) ?? [];
    const line = `- ${scope ? `**${scope}:** ` : ''}${text ?? subject} (${sha.slice(0, 7)})`;
    groups[breaking ? 'breaking' : type ?? 'other'].push(line);
  }
  const sections = Object.entries(groups).filter(([, lines]) => lines.length).map(([key, lines]) => `## ${titles[key]}\n\n${lines.join('\n')}\n`);
  const link = `https://github.com/${repo}/${from ? `compare/${from}...${to}` : `commits/${to}`}`;
  return `${sections.join('\n')}\n[All changes](${link})\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
  const lines = text => text.split('\n').filter(Boolean);
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha } = process.env;
  const existing = lines(run('git', 'tag', '--points-at', sha, 'v[0-9]*'));
  if (process.argv[2] === '--version') {
    const { GITHUB_REF: ref, PR_NUMBER: pr, HEAD_SHA } = process.env;
    console.log(versionName({ ref, sha: HEAD_SHA || sha, pr, tags: lines(run('git', 'tag', '--list')), tagsHere: existing, now: new Date() }));
  } else if (existing.length) {
    console.log(`Already released as ${existing[0]}`);
  } else {
    // The page already shows this tag, so it is not worked out again.
    const tag = process.env.RELEASE_TAG;
    if (!/^v[\d.]+$/.test(tag ?? '')) throw new Error('RELEASE_TAG is missing');
    // Newest release tag that is an ancestor of this commit, if there is one.
    const from = lines(run('git', 'tag', '--merged', sha, '--list', 'v[0-9]*', '--sort=-version:refname'))[0];
    const commits = lines(run('git', 'log', '--no-merges', '--format=%H %s', from ? `${from}..${sha}` : sha))
      .map(line => ({ sha: line.slice(0, 40), subject: line.slice(41) }));
    console.log(run('gh', 'release', 'create', tag, '--repo', repo, '--target', sha, '--title', tag, '--notes', releaseNotes(commits, { repo, from, to: tag })));
  }
}
