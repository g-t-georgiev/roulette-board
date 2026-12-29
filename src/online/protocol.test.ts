import { describe, expect, it } from 'vite-plus/test';
import {
  CODE_LENGTH,
  createTableCode,
  MAX_MESSAGE_LENGTH,
  parseClientMessage,
  parseTableCode,
} from './protocol';

const parse = (value: unknown) => parseClientMessage(JSON.stringify(value));

describe('table codes', () => {
  it('can be typed in lower case, and have no letters that look alike', () => {
    let next = 0;
    const code = createTableCode((max) => {
      next += 7;
      return next % max;
    });
    expect(code).toHaveLength(CODE_LENGTH);
    expect(parseTableCode(` ${code.toLowerCase()} `)).toBe(code);
    for (const wrong of ['', 'ABCD', 'ABCDEF', 'ABCD0', 'ABCDI', 'AB-DE', '../..']) {
      expect(parseTableCode(wrong)).toBeNull();
    }
  });
});

describe('messages from the browser', () => {
  it('accepts what the game sends', () => {
    const place = { n: 1, type: 'place', bets: [{ spot: 'red', stake: 5 }], asOne: true };
    expect(parse(place)).toEqual(place);
    expect(parse({ n: 2, type: 'react', reaction: 'ouch' })).toMatchObject({ reaction: 'ouch' });
    expect(parse({ n: 3, type: 'ready', extra: 1 })).toEqual({ n: 3, type: 'ready' });
  });

  it.each([
    'not json',
    'null',
    '[]',
    '{"type":"ready"}',
    '{"n":1,"type":"payOut"}',
    '{"n":1,"type":"place","bets":[]}',
    '{"n":1,"type":"place","bets":[{"spot":"red","stake":-5}]}',
    '{"n":1,"type":"place","bets":[{"spot":"red","stake":0.5}]}',
    '{"n":1,"type":"place","bets":[{"spot":"red","stake":"5"}]}',
    '{"n":1,"type":"react","reaction":"toString"}',
    '{"n":1,"type":"create","name":"A","rules":{"tableMin":0}}',
    `{"n":1,"type":"join","name":"${'A'.repeat(MAX_MESSAGE_LENGTH)}"}`,
  ])('rejects %.60s', (data) => {
    expect(parseClientMessage(data)).toBeNull();
  });

  it('takes only known rules, with the limits that belong together', () => {
    const rules = { variant: 'american', zeroRule: 'enPrison', tableMin: 1, tableMax: 9_999_999 };
    expect(parse({ n: 1, type: 'create', name: 'A', rules })).toMatchObject({
      rules: { variant: 'american', zeroRule: 'none', luckyNumbers: false, tableMax: 1000 },
    });
  });
});
