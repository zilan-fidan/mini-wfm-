export type KitComponent = { componentId: number; quantity: number };
export type ComponentsByKit = ReadonlyMap<number, readonly KitComponent[]>;

// Ondalık sayıların çarpımı ve toplamı, kayan nokta hatası biriktirmeden yapılır.
type Decimal = { coefficient: bigint; scale: number };

function decimal(value: number): Decimal {
  const [significand, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = significand.split('.');
  return { coefficient: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}

function add(a: Decimal, b: Decimal): Decimal {
  const scale = Math.max(a.scale, b.scale);
  return {
    coefficient: a.coefficient * 10n ** BigInt(scale - a.scale) + b.coefficient * 10n ** BigInt(scale - b.scale),
    scale,
  };
}

export function explodeKit(materialId: number, quantity: number, componentsByKit: ComponentsByKit): Map<number, number> {
  const totals = new Map<number, Decimal>();

  function visit(id: number, amount: Decimal): void {
    const components = componentsByKit.get(id);
    if (components === undefined) {
      const previous = totals.get(id);
      totals.set(id, previous ? add(previous, amount) : amount);
      return;
    }
    for (const component of components) {
      const factor = decimal(component.quantity);
      visit(component.componentId, {
        coefficient: amount.coefficient * factor.coefficient,
        scale: amount.scale + factor.scale,
      });
    }
  }

  visit(materialId, decimal(quantity));
  return new Map([...totals].map(([id, amount]) => {
    const quantity = Number(`${amount.coefficient}e${-amount.scale}`);
    if (!Number.isFinite(quantity)) throw new RangeError('Kit miktarı sayı sınırını aşıyor');
    const converted = decimal(quantity);
    if (add(amount, { coefficient: -converted.coefficient, scale: converted.scale }).coefficient !== 0n) {
      throw new RangeError('Kit miktarı hassasiyet kaybı olmadan gösterilemiyor');
    }
    return [id, quantity];
  }));
}
