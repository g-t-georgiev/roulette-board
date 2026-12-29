import { describe, expect, it } from 'vite-plus/test';
import { isPublished, readTunnelHost } from './tunnelAddress';

const answer = (data: unknown) => () => Promise.resolve({ json: () => Promise.resolve(data) });
const fail = () => Promise.reject(new Error('refused'));

describe('tunnel address', () => {
  it('reads the host name once the tunnel has one', async () => {
    const host = 'some-words.trycloudflare.com';
    expect(await readTunnelHost('127.0.0.1:1', answer({ hostname: host }))).toBe(host);
    expect(await readTunnelHost('127.0.0.1:1', answer({}))).toBe('');
    expect(await readTunnelHost('127.0.0.1:1', fail)).toBe('');
  });

  it('is published only when the name has an address', async () => {
    const host = 'some-words.trycloudflare.com';
    expect(await isPublished(host, answer({ Status: 0, Answer: [{ data: '104.16.0.1' }] }))).toBe(
      true
    );
    expect(await isPublished(host, answer({ Status: 3 }))).toBe(false);
    expect(await isPublished(host, answer({ Status: 0 }))).toBe(false);
    expect(await isPublished(host, fail)).toBe(false);
  });
});
