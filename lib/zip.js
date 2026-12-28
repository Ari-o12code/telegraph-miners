const u16 = (view, at) => view.getUint16(at, true);
const u32 = (view, at) => view.getUint32(at, true);

// Unpack one file from a small zip, up to maxBytes. pick chooses it by name.
export async function unzip(bytes, pick, maxBytes = 1_000_000) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && u32(view, end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("not a zip");
  let at = u32(view, end + 16);
  for (let left = u16(view, end + 10); left > 0; left -= 1) {
    if (u32(view, at) !== 0x02014b50) throw new Error("broken zip");
    const [method, size, nameSize, start] = [u16(view, at + 10), u32(view, at + 20), u16(view, at + 28), u32(view, at + 42)];
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize));
    at += 46 + nameSize + u16(view, at + 30) + u16(view, at + 32);
    if (!pick(name)) continue;
    const from = start + 30 + u16(view, start + 26) + u16(view, start + 28);
    const packed = bytes.subarray(from, from + size);
    if (method === 0) return { name, text: new TextDecoder().decode(packed) };
    if (method !== 8) throw new Error("unknown zip method");
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const decoder = new TextDecoder();
    let text = "";
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { name, text: text + decoder.decode() };
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("unpacked file too large");
      }
      text += decoder.decode(value, { stream: true });
    }
  }
  return null;
}
