// Her yolun ondalık çarpanlarını toplama bitene kadar tam olarak tutar.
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

function toNumber(exact: Decimal): number {
  const value = Number(`${exact.coefficient}e${-exact.scale}`);
  if (!Number.isFinite(value)) throw new RangeError('Hesaplanan miktar sayı sınırını aşıyor');
  const converted = decimal(value);
  if (add(exact, { coefficient: -converted.coefficient, scale: converted.scale }).coefficient !== 0n) {
    throw new RangeError('Hesaplanan miktar hassasiyet kaybı olmadan gösterilemiyor');
  }
  return value;
}

export function sumPaths(paths: readonly number[][]): number {
  let total: Decimal = { coefficient: 0n, scale: 0 };
  for (const path of paths) {
    let product: Decimal = { coefficient: 1n, scale: 0 };
    for (const quantity of path) {
      const factor = decimal(quantity);
      product = { coefficient: product.coefficient * factor.coefficient, scale: product.scale + factor.scale };
    }
    total = add(total, product);
  }
  return toNumber(total);
}

export function subtractQuantity(required: number, available: number): number {
  const balance = decimal(available);
  return toNumber(add(decimal(required), { coefficient: -balance.coefficient, scale: balance.scale }));
}
