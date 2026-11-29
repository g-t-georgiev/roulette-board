import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildBranchUrl,
  normalizePagesBase,
  renderLandingPageHtml,
  sanitizeBranchSlug,
  sortBranches,
  type BranchBuildInfo,
} from './pagesLanding';

interface GitBranchRef {
  name: string;
  ref: string;
  commitSha: string;
  commitMessage: string;
  author: string;
  updatedAt: string;
}

const ROOT_DIR = process.cwd();
const SITE_DIR = path.resolve(ROOT_DIR, '_site');
const WORKTREES_DIR = path.resolve(ROOT_DIR, '.gh-pages-worktrees');

function runCommand(
  cmd: string,
  args: readonly string[],
  cwd: string = ROOT_DIR,
  extraEnv?: Record<string, string>
): string {
  return execFileSync(cmd, [...args], {
    cwd,
    env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function tryRunCommand(
  cmd: string,
  args: readonly string[],
  cwd: string = ROOT_DIR
): string | null {
  try {
    return runCommand(cmd, args, cwd);
  } catch {
    return null;
  }
}

function isGitRepository(): boolean {
  return tryRunCommand('git', ['rev-parse', '--is-inside-work-tree']) === 'true';
}

function listActiveBranches(): GitBranchRef[] {
  const format =
    '%(refname:short)\t%(refname)\t%(objectname)\t%(contents:subject)\t%(authorname)\t%(committerdate:iso-strict)';

  const remoteRaw = tryRunCommand('git', [
    'for-each-ref',
    `--format=${format}`,
    'refs/remotes/origin',
  ]);
  const branches: GitBranchRef[] = [];

  if (remoteRaw) {
    for (const line of remoteRaw.split('\n')) {
      if (!line.trim()) continue;
      const [shortName, fullRef, sha, msg, author, date] = line.split('\t');
      if (!shortName || shortName === 'origin/HEAD' || shortName === 'origin/gh-pages') continue;
      const branchName = shortName.startsWith('origin/')
        ? shortName.slice('origin/'.length)
        : shortName;
      if (!branchName || branchName === 'HEAD' || branchName === 'gh-pages') continue;
      branches.push({
        name: branchName,
        ref: fullRef,
        commitSha: sha ?? '',
        commitMessage: msg ?? '',
        author: author ?? '',
        updatedAt: date ?? '',
      });
    }
  }

  if (branches.length > 0) {
    return branches;
  }

  const localRaw = tryRunCommand('git', ['for-each-ref', `--format=${format}`, 'refs/heads']);
  if (localRaw) {
    for (const line of localRaw.split('\n')) {
      if (!line.trim()) continue;
      const [shortName, fullRef, sha, msg, author, date] = line.split('\t');
      if (!shortName || shortName === 'gh-pages') continue;
      branches.push({
        name: shortName,
        ref: fullRef,
        commitSha: sha ?? '',
        commitMessage: msg ?? '',
        author: author ?? '',
        updatedAt: date ?? '',
      });
    }
  }

  return branches;
}

function copyStaticFallback(sourceDir: string, targetDir: string): void {
  fs.mkdirSync(targetDir, { recursive: true });
  const candidates = ['index.html', 'main.js', 'app', 'assets', 'utils', 'public'];
  for (const entry of candidates) {
    const src = path.join(sourceDir, entry);
    if (fs.existsSync(src)) {
      fs.cpSync(src, path.join(targetDir, entry), { recursive: true });
    }
  }
}

function buildWorktreeDirectory(
  worktreePath: string,
  targetDir: string,
  basePath: string
): 'built' | 'static' {
  const pkgPath = path.join(worktreePath, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    copyStaticFallback(worktreePath, targetDir);
    return 'static';
  }

  const pkgRaw = fs.readFileSync(pkgPath, 'utf8');
  const pkgParsed: unknown = JSON.parse(pkgRaw);
  const hasBuildScript =
    typeof pkgParsed === 'object' &&
    pkgParsed !== null &&
    'scripts' in pkgParsed &&
    typeof pkgParsed.scripts === 'object' &&
    pkgParsed.scripts !== null &&
    'build' in pkgParsed.scripts &&
    typeof pkgParsed.scripts.build === 'string' &&
    pkgParsed.scripts.build.length > 0;

  if (!hasBuildScript) {
    copyStaticFallback(worktreePath, targetDir);
    return 'static';
  }

  const lockFile = path.join(worktreePath, 'bun.lock');
  if (fs.existsSync(lockFile)) {
    try {
      runCommand('bun', ['install', '--frozen-lockfile'], worktreePath);
    } catch {
      runCommand('bun', ['install'], worktreePath);
    }
  } else {
    runCommand('bun', ['install'], worktreePath);
  }

  runCommand('bun', ['run', 'build'], worktreePath, {
    VITE_BASE_PATH: basePath,
  });

  const distDir = path.join(worktreePath, 'dist');
  if (fs.existsSync(distDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
    fs.cpSync(distDir, targetDir, { recursive: true });
    return 'built';
  }

  copyStaticFallback(worktreePath, targetDir);
  return 'static';
}

function render404Html(baseRoot: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Build Not Found — Grand Felt Roulette</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #061810;
        color: #f8fafc;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        text-align: center;
        padding: 24px;
      }
      a {
        color: #eab308;
        font-weight: 700;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Branch build not found</h1>
      <p>Return to the <a href="${baseRoot}">active branches directory</a> to open an available build.</p>
    </main>
  </body>
</html>
`;
}

function main(): void {
  const baseRoot = normalizePagesBase(process.env.PAGES_BASE ?? '/');
  const repositorySlug = process.env.GITHUB_REPOSITORY ?? 'g-t-georgiev/roulette-board';

  fs.rmSync(SITE_DIR, { recursive: true, force: true });
  fs.mkdirSync(SITE_DIR, { recursive: true });
  fs.rmSync(WORKTREES_DIR, { recursive: true, force: true });

  const builtInfos: BranchBuildInfo[] = [];

  if (!isGitRepository()) {
    // Fallback for local/container smoke builds without a .git directory
    const slug = sanitizeBranchSlug('main');
    const url = buildBranchUrl(baseRoot, 'main');
    const targetDir = path.join(SITE_DIR, slug);

    runCommand('bun', ['run', 'build'], ROOT_DIR, {
      VITE_BASE_PATH: url,
    });
    fs.mkdirSync(targetDir, { recursive: true });
    fs.cpSync(path.join(ROOT_DIR, 'dist'), targetDir, { recursive: true });

    builtInfos.push({
      name: 'main',
      slug,
      url,
      commitSha: 'workspace',
      commitMessage: 'Local workspace build',
      author: 'Local',
      updatedAt: new Date().toISOString(),
      status: 'built',
    });
  } else {
    const branches = listActiveBranches();
    fs.mkdirSync(WORKTREES_DIR, { recursive: true });

    try {
      for (let i = 0; i < branches.length; i += 1) {
        const branch = branches[i];
        const slug = sanitizeBranchSlug(branch.name);
        const url = buildBranchUrl(baseRoot, branch.name);
        const targetDir = path.join(SITE_DIR, slug);
        const wtPath = path.join(WORKTREES_DIR, `wt-${i}`);

        console.info(`Building branch "${branch.name}" -> ${url}`);

        let status: 'built' | 'static' | 'failed' = 'failed';
        try {
          runCommand('git', ['worktree', 'add', '--detach', wtPath, branch.ref]);
          status = buildWorktreeDirectory(wtPath, targetDir, url);
        } catch (err) {
          console.error(`Failed to build branch ${branch.name}:`, err);
          status = 'failed';
        } finally {
          tryRunCommand('git', ['worktree', 'remove', '--force', wtPath]);
          fs.rmSync(wtPath, { recursive: true, force: true });
        }

        builtInfos.push({
          name: branch.name,
          slug,
          url,
          commitSha: branch.commitSha,
          commitMessage: branch.commitMessage,
          author: branch.author,
          updatedAt: branch.updatedAt,
          status,
        });
      }
    } finally {
      tryRunCommand('git', ['worktree', 'prune']);
      fs.rmSync(WORKTREES_DIR, { recursive: true, force: true });
    }
  }

  const landingHtml = renderLandingPageHtml({
    branches: sortBranches(builtInfos),
    baseRoot,
    generatedAt: new Date().toISOString(),
    repositorySlug,
  });

  fs.writeFileSync(path.join(SITE_DIR, 'index.html'), landingHtml, 'utf8');
  fs.writeFileSync(path.join(SITE_DIR, '404.html'), render404Html(baseRoot), 'utf8');
  fs.writeFileSync(path.join(SITE_DIR, '.nojekyll'), '', 'utf8');

  console.info(`Generated multi-branch GitHub Pages output in ${SITE_DIR}`);
}

main();
