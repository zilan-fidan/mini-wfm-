import { attachmentDisposition, detectAttachmentMimeType } from './attachment-file';

describe('Dosya eki türü ve indirme adı', () => {
  it.each([
    ['JPEG', 'ffd8ffe000', 'image/jpeg'],
    ['PNG', '89504e470d0a1a0a00', 'image/png'],
    ['PDF', '255044462d', 'application/pdf'],
    ['program', '4d5a0000', undefined],
    ['metin', '74657874', undefined],
    ['eksik PNG', '89504e470d0a1a', undefined],
    ['eksik JPEG', 'ffd8', undefined],
    ['eksik PDF', '255044', undefined],
    ['boş', '', undefined],
  ])('%s imzasını doğrular', (_, hex, expected) => {
    expect(detectAttachmentMimeType(Buffer.from(hex, 'hex'))).toBe(expected);
  });

  it('yol ayırıcıları ve CRLF karakterlerini çıkarır, UTF-8 indirme adını kodlar', () => {
    expect(attachmentDisposition('../k\\çağ"rı\r\n.pdf')).toBe(
      'attachment; filename=".._k__a__r___.pdf"; filename*=UTF-8\'\'.._k_%C3%A7a%C4%9F%22r%C4%B1__.pdf',
    );
  });
});
