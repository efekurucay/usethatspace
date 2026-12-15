// Validate the canonical URL in both the browser and the desktop network partition.
export function apiDestination(address: string, workspace: string): URL | undefined {
  if (
    address.length > 2048 ||
    !/^https:\/\/[^/?#@]+(?:[/?]|$)/i.test(address) ||
    /[\s\\#\x00-\x1f\x7f]/.test(address)
  )
    return;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return;
  }
  if (
    url.href.length > 2048 ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hostname === new URL(workspace).hostname ||
    url.hostname.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) ||
    /\.(?:localhost|local|internal|lan|home|arpa|onion)$/.test(url.hostname)
  )
    return;
  return url;
}
