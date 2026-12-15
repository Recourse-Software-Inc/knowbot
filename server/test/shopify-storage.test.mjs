// When KnowBot's own storage (KnowDrive, where the shop records live) refuses the server's key or fails, the app home
// gets a 503 storage_unavailable with a message that says it's on our side, and the log names the key to check. On
// 2026-12-13 a refused key surfaced as a bare 500 and "Couldn't load your store" for every store, a reviewer's included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShopify, guardStore, STORAGE_MESSAGE, ShopifyError } from '../shopify.mjs';
import { signSessionToken } from './fake-shopify.mjs';

const CID = 'test-client-id', SECRET = 'test-client-secret';
const shop = 'app-review-test.myshopify.com';

test('guardStore: a refused key becomes 503 storage_unavailable, and the log names the key', async () => {
  const lines = [];
  const s = guardStore({ get: async () => { throw new Error('HTTP 401'); }, put: async () => {} }, 'shop record', (l) => lines.push(l));
  await assert.rejects(s.get(shop), (e) => e instanceof ShopifyError && e.status === 503 && e.code === 'storage_unavailable' && e.message === STORAGE_MESSAGE);
  assert.match(lines[0], /app-review-test\.myshopify\.com: KnowDrive refused the server's key \(HTTP 401\) on get of the shop record\. Check KNOWDRIVE_API_KEY\./);
  await s.put({ shop }); // a working operation is untouched
});

test('guardStore: an outage is named as such; a ShopifyError passes through unchanged', async () => {
  const lines = [];
  const s = guardStore({ list: async () => { throw new Error('knowDrive listing files failed: timed out'); },
    get: async () => { throw new ShopifyError(409, 'no_token', 'reconnect'); } }, 'shop record', (l) => lines.push(l));
  await assert.rejects(s.list(), (e) => e.code === 'storage_unavailable');
  assert.match(lines[0], /all shops: KnowDrive failed \(knowDrive listing files failed: timed out\) on list/);
  assert.doesNotMatch(lines[0], /KNOWDRIVE_API_KEY/);
  await assert.rejects(s.get(shop), (e) => e.code === 'no_token');
  assert.equal(lines.length, 1);
});

test('the app home session: storage refused → 503 with the clear message, not a 500', async () => {
  const lines = [];
  const sh = createShopify({ env: { KNOWBOT_SHOPIFY_CLIENT_ID: CID, KNOWBOT_SHOPIFY_CLIENT_SECRET: SECRET }, log: (l) => lines.push(l),
    state: { get: async () => { throw new Error('HTTP 401'); }, put: async () => { throw new Error('HTTP 401'); } }, bots: {} });
  const token = signSessionToken({ shop, clientId: CID, secret: SECRET });
  await assert.rejects(sh.session({ headers: { authorization: `Bearer ${token}` } }), (e) => e.status === 503 && e.code === 'storage_unavailable');
  assert.ok(lines.some((l) => /refused the server's key \(HTTP 401\)/.test(l)), lines.join('\n'));
});
