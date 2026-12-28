// Who may talk to the local server. It only listens on 127.0.0.1, but any web page open in a browser on this
// laptop can still send requests there, so everything that does not come from this app's own screens is refused.
import type http from 'node:http';

/** Null when the request is fine, else the reason it is refused. */
export function refuse(method: string, headers: http.IncomingHttpHeaders, port: number): string | null {
  const own = [`127.0.0.1:${port}`, `localhost:${port}`];
  // A site can point its own name at 127.0.0.1; the Host header still carries that name.
  if (!own.includes(String(headers.host ?? '').toLowerCase())) return 'This address is not allowed.';
  if (headers.origin !== undefined && !own.some((h) => headers.origin === `http://${h}`)) return 'Requests from other sites are not allowed.';
  // Without this, a page could send a "simple" request that the browser does not check first.
  if (method !== 'GET' && method !== 'HEAD' && !/^application\/json\b/i.test(String(headers['content-type'] ?? ''))) return 'Send JSON.';
  return null;
}
