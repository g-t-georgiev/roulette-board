type Fetch = (url: string) => Promise<{ json(): Promise<unknown> }>;

async function readJson(url: string, fetchUrl: Fetch): Promise<Record<string, unknown>> {
  try {
    const response = await fetchUrl(url);
    const data = await response.json();
    return typeof data === 'object' && data !== null ? { ...data } : {};
  } catch {
    // Not there yet, or no connection. The caller asks again.
    return {};
  }
}

/** The public host name of the running tunnel, or empty when there is none yet. */
export async function readTunnelHost(metrics: string, fetchUrl: Fetch = fetch): Promise<string> {
  const { hostname } = await readJson(`http://${metrics}/quicktunnel`, fetchUrl);
  return typeof hostname === 'string' ? hostname : '';
}

/**
 * Whether browsers can find the host. This asks over HTTPS, because the resolver of this
 * computer would remember a "no such name" and keep the address broken for longer.
 */
export async function isPublished(host: string, fetchUrl: Fetch = fetch): Promise<boolean> {
  const url = `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`;
  const { Status, Answer } = await readJson(url, fetchUrl);
  return Status === 0 && Array.isArray(Answer) && Answer.length > 0;
}
