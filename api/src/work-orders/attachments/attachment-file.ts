export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_SIZE_ERROR = 'Dosya en fazla 5 MB olabilir';

const signatures = [
  { bytes: Buffer.from([0xff, 0xd8, 0xff]), mimeType: 'image/jpeg' },
  { bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), mimeType: 'image/png' },
  { bytes: Buffer.from('%PDF'), mimeType: 'application/pdf' },
] as const;

export function detectAttachmentMimeType(bytes: Buffer) {
  return signatures.find(({ bytes: prefix }) => bytes.subarray(0, prefix.length).equals(prefix))?.mimeType;
}

export function attachmentDisposition(originalName: string): string {
  const name = originalName.replace(/[\x00-\x1f\x7f-\x9f/\\]/g, '_').trim() || 'dosya';
  const fallback = name.replace(/[^\x20-\x7e]|["%]/g, '_');
  const encoded = encodeURIComponent(Buffer.from(name).toString('utf8')).replace(/['()*]/g, (char) =>
    '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
