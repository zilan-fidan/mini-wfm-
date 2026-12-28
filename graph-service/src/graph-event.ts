import Joi from 'joi';

export const kinds = [
  'warehouseChanged', 'warehouseLinksChanged', 'materialChanged', 'materialComponentsChanged',
  'materialSubstitutesChanged', 'stockChanged', 'workOrderMaterialsChanged',
] as const;

export type GraphRecord = { kind: typeof kinds[number]; key: string; data: Record<string, unknown> };
export type GraphEvent = GraphRecord & { revision: string; transactionId: string };
export type GraphSnapshot = { snapshot: string; records: GraphRecord[] };

const envelope = Joi.object({
  kind: Joi.string().valid(...kinds).required(),
  key: Joi.string().pattern(/^[a-zA-Z]+:\d+(?::\d+)?$/).required(),
  revision: Joi.string().pattern(/^\d+$/).required(),
  transactionId: Joi.string().pattern(/^\d+$/).required(),
  data: Joi.object().unknown(true).required(),
});

const id = Joi.number().integer().positive().required();
const positive = Joi.number().positive().required();
const deleted = Joi.boolean();
const pair = { fromId: id, toId: id, deleted };
const pairOrList = (single: Joi.ObjectSchema, target: Joi.ObjectSchema) => Joi.alternatives().try(
  single,
  Joi.object({ fromId: id, targets: Joi.array().items(target).required() }),
);

export function parseEvent(input: unknown, expectedKind: GraphEvent['kind']): GraphEvent {
  const event = Joi.attempt(input, envelope) as GraphEvent;
  if (event.kind !== expectedKind) throw new Error('Graf olay türü kuyruk deseniyle uyuşmuyor');
  const schemas = {
    warehouseChanged: event.key.startsWith('team:')
      ? Joi.object({ id, name: Joi.string().when('deleted', { is: true, otherwise: Joi.required() }), deleted })
      : Joi.object({
        id, code: Joi.string().when('deleted', { is: true, otherwise: Joi.required() }),
        type: Joi.string().valid('CENTRAL', 'REGIONAL', 'VEHICLE'), teamId: Joi.number().integer().positive().allow(null),
        active: Joi.boolean(), deleted,
      }),
    warehouseLinksChanged: pairOrList(Joi.object({ ...pair, hours: positive.when('deleted', { is: true, then: Joi.optional() }) }), Joi.object({ toId: id, hours: positive })),
    materialChanged: Joi.object({ id, code: Joi.string(), unit: Joi.string().valid('PIECE', 'METER', 'KG'), isKit: Joi.boolean(), deleted }),
    materialComponentsChanged: pairOrList(Joi.object({ ...pair, qty: positive.when('deleted', { is: true, then: Joi.optional() }) }), Joi.object({ toId: id, qty: positive })),
    materialSubstitutesChanged: pairOrList(Joi.object(pair), Joi.object({ toId: id })),
    stockChanged: Joi.object({ warehouseId: id, materialId: id, quantity: Joi.number().min(0).required(), version: id, deleted }),
    workOrderMaterialsChanged: Joi.object({
      id, code: Joi.string(), status: Joi.string(), teamId: Joi.number().integer().positive().allow(null), materials: Joi.array().items(Joi.object({ materialId: id, quantity: positive })), deleted,
    }),
  };
  Joi.attempt(event.data, schemas[event.kind]);
  return event;
}

export function snapshotContains(snapshot: string, transactionId: string): boolean {
  const [, upper, active] = snapshot.split(':');
  return BigInt(transactionId) < BigInt(upper) && !active.split(',').includes(transactionId);
}
