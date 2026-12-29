import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { getServerUrl } from './serverUrl';

describe('getServerUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('uses the address of the page when one server has the game and the tables', () => {
    vi.stubEnv('VITE_ONLINE_URL', 'same-origin');
    vi.stubGlobal('window', { location: { origin: 'https://some-words.trycloudflare.com' } });
    expect(getServerUrl()).toBe('wss://some-words.trycloudflare.com');
    vi.stubGlobal('window', { location: { origin: 'http://localhost:8787' } });
    expect(getServerUrl()).toBe('ws://localhost:8787');
  });

  it('uses the configured address', () => {
    vi.stubEnv('VITE_ONLINE_URL', 'wss://tables.example');
    expect(getServerUrl()).toBe('wss://tables.example');
  });

  it('has no address in a build without one', () => {
    vi.stubEnv('VITE_ONLINE_URL', '');
    vi.stubEnv('DEV', false);
    expect(getServerUrl()).toBe('');
  });
});
