/**
 * Temporal connection options from the environment.
 *
 * TLS and API key are opt-in: with neither TEMPORAL_TLS nor TEMPORAL_API_KEY set,
 * the result is `{ address }`, identical to the upstream default.
 *
 *   TEMPORAL_ADDRESS - Temporal server address (default: localhost:7233)
 *   TEMPORAL_TLS     - set to exactly "1" to enable TLS with system CAs
 *   TEMPORAL_API_KEY - sent as a bearer token (Authorization header)
 */
export interface TemporalConnectionOptions {
  address: string;
  tls?: true;
  apiKey?: string;
}

export function temporalConnectionOptions(env: NodeJS.ProcessEnv): TemporalConnectionOptions {
  const options: TemporalConnectionOptions = { address: env.TEMPORAL_ADDRESS || 'localhost:7233' };
  if (env.TEMPORAL_TLS === '1') options.tls = true;
  if (env.TEMPORAL_API_KEY) options.apiKey = env.TEMPORAL_API_KEY;
  return options;
}
