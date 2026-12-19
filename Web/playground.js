// A link that opens Swift code in the Cadova Playground. The playground keeps code in the address fragment,
// compressed with raw deflate and written as URL-safe base64, so a link carries it and nothing is uploaded.
// Only web-standard APIs are used, so this runs in a browser and in Node alike.

export const PLAYGROUND = 'https://playground.cadova.org/';

export async function playgroundUrl(code) {
  const stream = new Blob([code]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return `${PLAYGROUND}#code=${encoded}`;
}

// The opposite, to check a link
export async function codeFromPlaygroundUrl(url) {
  const encoded = new URLSearchParams(new URL(url).hash.slice(1)).get('code');
  const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}
