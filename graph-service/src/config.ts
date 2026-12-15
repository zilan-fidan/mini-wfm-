import 'dotenv/config';
import Joi from 'joi';

type GraphConfig = {
  PORT: number;
  NEO4J_URI: string;
  NEO4J_USER: string;
  NEO4J_PASSWORD: string;
  RABBITMQ_URL: string;
  GRAPH_RABBITMQ_QUEUE: string;
  WORKFORCE_SERVICE_HOST: string;
  WORKFORCE_SERVICE_PORT: number;
};

export function loadConfig(): GraphConfig {
  const { error, value } = Joi.object({
    PORT: Joi.number().port().default(4003),
    NEO4J_URI: Joi.string().uri({ scheme: ['bolt', 'neo4j'] }).default('bolt://127.0.0.1:7687'),
    NEO4J_USER: Joi.string().default('neo4j'),
    NEO4J_PASSWORD: Joi.string().min(8).default('mini-wfm-graph'),
    RABBITMQ_URL: Joi.string().uri({ scheme: ['amqp', 'amqps'] }).default('amqp://wfm:wfm@localhost:5672'),
    GRAPH_RABBITMQ_QUEUE: Joi.string().min(1).default('inventory-graph'),
    WORKFORCE_SERVICE_HOST: Joi.string().default('127.0.0.1'),
    WORKFORCE_SERVICE_PORT: Joi.number().port().default(4001),
  }).unknown(true).validate(process.env);
  if (error) throw new Error(error.message);
  return value as GraphConfig;
}
