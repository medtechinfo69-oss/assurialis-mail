export async function encryptFileForUpload(file: File) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const keyBytes = await crypto.subtle.exportKey('raw', key);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await file.arrayBuffer());
  const combined = new Uint8Array(iv.length + encrypted.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(encrypted), iv.length);
  const keyBase64 = btoa(Array.from(new Uint8Array(keyBytes), (byte) => String.fromCharCode(byte)).join(''));
  const ivBase64 = btoa(Array.from(iv, (byte) => String.fromCharCode(byte)).join(''));
  return { blob: new Blob([combined], { type: 'application/octet-stream' }), keyBase64, ivBase64 };
}
