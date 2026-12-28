import { explodeKit, type ComponentsByKit } from './explode-kit';

describe('explodeKit', () => {
  const kit: ComponentsByKit = new Map([
    [10, Object.freeze([{ componentId: 1, quantity: 4 }, { componentId: 2, quantity: 1 }])],
    [20, Object.freeze([{ componentId: 10, quantity: 2 }, { componentId: 3, quantity: 50 }])],
  ]);

  it.each([
    [20, 1, [[1, 8], [2, 2], [3, 50]]],
    [20, 3, [[1, 24], [2, 6], [3, 150]]],
    [1, 2, [[1, 2]]],
  ] as const)('malzeme %i miktar %i için yaprakları hesaplar', (id, quantity, expected) => {
    const before = JSON.stringify([...kit]);
    expect([...explodeKit(id, quantity, kit)]).toEqual(expected);
    expect(JSON.stringify([...kit])).toBe(before);
  });

  it('birden çok dalda geçen malzemeyi ondalık hatası olmadan toplar ve boş kitte sonlanır', () => {
    const graph: ComponentsByKit = new Map([
      [10, [{ componentId: 1, quantity: 0.1 }]],
      [20, [{ componentId: 10, quantity: 3 }, { componentId: 1, quantity: 0.2 }]],
      [30, []],
    ]);
    expect(explodeKit(20, 1, graph)).toEqual(new Map([[1, 0.5]]));
    expect(explodeKit(30, 1, graph).size).toBe(0);
  });

  it('stok sınırının üzerindeki kesin toplamı sınır değerine yuvarlamaz', () => {
    const graph: ComponentsByKit = new Map([
      [10, [{ componentId: 1, quantity: 0.0001 }]],
      [20, [{ componentId: 1, quantity: 1_000_000_000 }, { componentId: 10, quantity: 0.0001 }]],
    ]);
    expect(() => explodeKit(20, 1, graph)).toThrow(RangeError);
  });
});
