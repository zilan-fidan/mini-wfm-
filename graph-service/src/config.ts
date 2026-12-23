import 'dotenv/config';
import Joi from 'joi';

type GraphConfig = {
  LISTEN_HOST: string;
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
    // TCP dinleme adresi. Varsayılan yalnızca bu bilgisayar; Docker'da container ağı için 0.0.0.0 verilir
    LISTEN_HOST: Joi.string().hostname().default('127.0.0.1'),
    PORT: Joi.number().port().default(4003),
    NEO4J_URI: Joi.string().uri({ scheme: ['bolt', 'neo4j'] }).default('bolt://127.0.0.1:7687'),
    NEO4J_USER: Joi.string().default('neo4j'),
    // Parolaların varsayılanı yoktur: yerelde graph-service/.env, Docker'da kök .env üzerinden verilir
    NEO4J_PASSWORD: Joi.string().min(8).required(),
    RABBITMQ_URL: Joi.string().uri({ scheme: ['amqp', 'amqps'] }).required(),
    GRAPH_RABBITMQ_QUEUE: Joi.string().min(1).default('inventory-graph'),
    WORKFORCE_SERVICE_HOST: Joi.string().default('127.0.0.1'),
    WORKFORCE_SERVICE_PORT: Joi.number().port().default(4001),
  }).unknown(true).validate(process.env);
  if (error) throw new Error(error.message);
  return value as GraphConfig;
}
