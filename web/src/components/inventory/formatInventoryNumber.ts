const inventoryNumber = new Intl.NumberFormat('tr-TR', { maximumSignificantDigits: 21 });

export function formatInventoryNumber(value: number): string {
  return inventoryNumber.format(value);
}
