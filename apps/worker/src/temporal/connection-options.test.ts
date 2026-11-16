import assert from 'node:assert/strict';
import { test } from 'node:test';
import { temporalConnectionOptions } from './connection-options.js';

test('defaults match upstream', () => assert.deepEqual(temporalConnectionOptions({}), { address: 'localhost:7233' }));
test('tls and apiKey are opt-in', () =>
  assert.deepEqual(temporalConnectionOptions({ TEMPORAL_ADDRESS: 'h:443', TEMPORAL_TLS: '1', TEMPORAL_API_KEY: 'k' }), {
    address: 'h:443',
    tls: true,
    apiKey: 'k',
  }));
test('TEMPORAL_TLS other than 1 is off', () =>
  assert.equal(temporalConnectionOptions({ TEMPORAL_TLS: 'true' }).tls, undefined));
