import { describe, expect, it } from 'vite-plus/test';
import { findHeaderProblem, readHeader } from './commitMessage';

describe('Commit header check', () => {
  it.each([
    'feat: add rebet',
    'fix(engine): refund bets on setup',
    'feat(api)!: remove v1 endpoint',
    `fix: ${'a'.repeat(67)} (#123)`,
    'Merge branch dev into main',
    'fixup! feat: add rebet',
  ])('accepts %s', (header) => {
    expect(findHeaderProblem(header)).toBeNull();
  });

  it.each(['', 'Add rebet', 'feature: add rebet', 'feat:add rebet', 'feat: add rebet.', 'feat: '])(
    'rejects "%s"',
    (header) => {
      expect(findHeaderProblem(header)).not.toBeNull();
    }
  );

  it('rejects headers over 72 characters', () => {
    expect(findHeaderProblem(`fix: ${'a'.repeat(68)}`)).toContain('73 characters');
  });

  it('skips blank lines and comments when reading the header', () => {
    expect(readHeader('\n# comment\r\nfix: keep stake\r\n\r\nbody')).toBe('fix: keep stake');
  });
});
