/** The table server is at the address that the page itself came from. */
const SAME_ORIGIN = 'same-origin';

/**
 * The address of the table server, or empty when there is none. A build only knows it from
 * VITE_ONLINE_URL. In development, it is the local server from `vp run dev:tables`.
 */
export function getServerUrl(): string {
  const configured: unknown = import.meta.env.VITE_ONLINE_URL;
  if (configured === SAME_ORIGIN) return window.location.origin.replace(/^http/, 'ws');
  if (typeof configured === 'string' && configured !== '') return configured;
  return import.meta.env.DEV ? `ws://${window.location.hostname || 'localhost'}:8787` : '';
}
