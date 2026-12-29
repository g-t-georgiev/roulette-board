const TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'perf',
  'test',
  'build',
  'ci',
  'chore',
  'revert',
] as const;

const MAX_HEADER_LENGTH = 72;
const HEADER_PATTERN = new RegExp(`^(?:${TYPES.join('|')})(?:\\([^()\\s]+\\))?!?: \\S.*$`);

/** Messages Git writes itself, and commits that a rebase will fold away. */
const GENERATED_PATTERN = /^(?:Merge |Revert "|fixup! |squash! |amend! )/;

/** Returns what is wrong with a commit header, or null when it is fine. */
export function findHeaderProblem(header: string): string | null {
  if (GENERATED_PATTERN.test(header)) return null;
  if (!HEADER_PATTERN.test(header)) {
    return `Use "type(optional scope): description" with one of these types: ${TYPES.join(', ')}.`;
  }
  // GitHub appends the pull request number when it merges
  const ownHeader = header.replace(/ \(#\d+\)$/, '');
  if (ownHeader.length > MAX_HEADER_LENGTH) {
    return `The header has ${ownHeader.length} characters. The limit is ${MAX_HEADER_LENGTH}.`;
  }
  if (ownHeader.endsWith('.')) return 'Remove the period at the end of the header.';
  return null;
}

/** Returns the first line of a commit message file that is not blank or a comment. */
export function readHeader(message: string): string {
  const lines = message.split(/\r?\n/);
  return lines.find((line) => line.trim() !== '' && !line.startsWith('#'))?.trimEnd() ?? '';
}
