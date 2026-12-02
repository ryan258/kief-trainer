// Only loopback names on this port count as same-origin for local preview.
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

export function previewOrigin(host, port) {
  const value = typeof host === 'string' ? host.toLowerCase() : '';
  const name = LOOPBACK_HOSTS.find(candidate => value === `${candidate}:${port}`);
  return `http://${name || '127.0.0.1'}:${port}`;
}
