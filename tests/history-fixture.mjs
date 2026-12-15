// All hashes cover original, uncompressed bytes. See docs/validation.md for provenance.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root = new URL('./fixtures/', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('history.json', root)));

export function historyFixture(name) {
  const entry = catalog.find(record => record.source === 'v1.4.0:' + name);
  assert.ok(entry, 'Unknown baseline ' + name);
  const bytes = gunzipSync(readFileSync(new URL(entry.file, root)));
  assert.equal(bytes.length, entry.bytes, name);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, name);
  return bytes;
}
