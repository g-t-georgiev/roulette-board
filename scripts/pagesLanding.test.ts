import { describe, expect, it } from 'vite-plus/test';
import {
  buildBranchUrl,
  normalizePagesBase,
  renderLandingPageHtml,
  sanitizeBranchSlug,
  sortBranches,
  type BranchBuildInfo,
} from './pagesLanding';

describe('GitHub Pages Multi-Branch Landing Generator', () => {
  it('normalizes pages base roots properly', () => {
    expect(normalizePagesBase('/')).toBe('/');
    expect(normalizePagesBase('')).toBe('/');
    expect(normalizePagesBase('/roulette-board')).toBe('/roulette-board/');
    expect(normalizePagesBase('roulette-board/')).toBe('/roulette-board/');
  });

  it('sanitizes branch names into clean endpoint paths', () => {
    expect(sanitizeBranchSlug('main')).toBe('main');
    expect(sanitizeBranchSlug('dev')).toBe('dev');
    expect(sanitizeBranchSlug('feature/wheel-physics')).toBe('feature/wheel-physics');
    expect(sanitizeBranchSlug('../unsafe//branch name')).toBe('unsafe/branch-name');
  });

  it('builds endpoint URLs matching branch names', () => {
    expect(buildBranchUrl('/', 'main')).toBe('/main/');
    expect(buildBranchUrl('/roulette-board/', 'dev')).toBe('/roulette-board/dev/');
    expect(buildBranchUrl('/roulette-board', 'feature/chips')).toBe(
      '/roulette-board/feature/chips/'
    );
  });

  it('orders main and dev ahead of feature branches', () => {
    const unsorted: BranchBuildInfo[] = [
      {
        name: 'feature/sounds',
        slug: 'feature/sounds',
        url: '/feature/sounds/',
        commitSha: 'ccc3333',
        commitMessage: 'Add chimes',
        author: 'Alice',
        updatedAt: '2026-11-29T10:00:00Z',
        status: 'built',
      },
      {
        name: 'dev',
        slug: 'dev',
        url: '/dev/',
        commitSha: 'bbb2222',
        commitMessage: 'Dev integration',
        author: 'Bob',
        updatedAt: '2026-11-28T10:00:00Z',
        status: 'built',
      },
      {
        name: 'main',
        slug: 'main',
        url: '/main/',
        commitSha: 'aaa1111',
        commitMessage: 'Initial release',
        author: 'Carol',
        updatedAt: '2026-11-27T10:00:00Z',
        status: 'built',
      },
    ];

    const sorted = sortBranches(unsorted);
    expect(sorted.map((b) => b.name)).toEqual(['main', 'dev', 'feature/sounds']);
  });

  it('renders landing HTML listing all active branch endpoints and escaping untrusted strings', () => {
    const html = renderLandingPageHtml({
      baseRoot: '/roulette-board/',
      generatedAt: '2026-11-29T08:00:00Z',
      repositorySlug: 'g-t-georgiev/roulette-board',
      branches: [
        {
          name: 'main',
          slug: 'main',
          url: '/roulette-board/main/',
          commitSha: '1234567890',
          commitMessage: 'Release <canvas> engine',
          author: 'Author',
          updatedAt: '2026-11-29T08:00:00Z',
          status: 'built',
        },
        {
          name: 'dev',
          slug: 'dev',
          url: '/roulette-board/dev/',
          commitSha: 'abcdef1234',
          commitMessage: 'Dev branch',
          author: 'Author',
          updatedAt: '2026-11-29T07:00:00Z',
          status: 'built',
        },
      ],
    });

    expect(html).toContain('Active Branch Builds');
    expect(html).toContain('href="./main/"');
    expect(html).toContain('href="./dev/"');
    expect(html).toContain('/roulette-board/main/');
    expect(html).toContain('/roulette-board/dev/');
    expect(html).toContain('Release &lt;canvas&gt; engine');
    expect(html).not.toContain('Release <canvas> engine');
  });
});
