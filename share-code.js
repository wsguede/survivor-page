// Turns a list into text for a link, and back again. The text goes after the "#" in
// the address, which browsers do not send to the website.
window.ShareCode = (() => {
  const LIMIT = 2_000_000;

  async function pipe(bytes, transform) {
    const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      // Stops a tiny link from unpacking into something huge.
      if (size > LIMIT) { reader.cancel(); throw new Error('too large'); }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  async function encode(list) {
    const bytes = await pipe(new TextEncoder().encode(JSON.stringify(list)), new CompressionStream('deflate'));
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // Throws if the text is damaged: the compressed format includes a checksum.
  async function decode(code) {
    const text = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(text, char => char.charCodeAt(0));
    const list = JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate'))));
    if (!list || typeof list !== 'object' || !Array.isArray(list.order)) throw new Error('not a shared list');
    return list;
  }

  return { encode, decode };
})();
