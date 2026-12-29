import fs from 'node:fs';
import { findHeaderProblem, readHeader } from './commitMessage';

// Usage: check-commit-message.ts --file <path>   (commit-msg hook)
//        check-commit-message.ts <header>        (pull request title in CI)
const [first, second] = process.argv.slice(2);
const header = first === '--file' ? readHeader(fs.readFileSync(second, 'utf8')) : (first ?? '');
const problem = findHeaderProblem(header);

if (problem) {
  console.error(`Invalid commit header: ${header || '(empty)'}\n${problem}`);
  process.exitCode = 1;
}
