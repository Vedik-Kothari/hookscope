import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, comparable, protect, curl } from './src/inspect.js';

test('nested fields and positional arrays include null, type changes and missing keys', () => {
  const rows = compare({ user: { old: null }, a: [1,null,{}] }, { user: { new: true }, a: ['1',null,[],2] });
  assert.deepEqual(rows.map(r => [r.path,r.change]), [
    ['user.old','removed'], ['user.new','added'], ['a[0]','modified'],
    ['a[1]','unchanged'], ['a[2]','modified'], ['a[3]','added'],
  ]);
});

test('raw text comparison and safe POSIX shell quoting', () => {
  const row = { body: "it's a sample", method: 'POST' };
  assert.equal(compare(comparable(row), comparable({ body: 'other' })).find(r => r.path === 'raw').change,'modified');
  assert.ok(curl(row).includes("'\\''"));
});

test('masking covers arrays, credentials, query, raw and exported views without changing originals', () => {
  const bodyParsed = { members: [{ password: 'private' }], signing_secret: 'private', amount: 3 };
  const row = { bodyParsed, body: JSON.stringify(bodyParsed), headers: { Cookie: 'private',
    Authorization: 'private', 'x-api-key': 'private' }, query: { accessToken: 'private' }, method: 'POST' };
  for (const view of [protect(row), comparable(row), curl(row), protect({ body:'password=private' })]) {
    assert.ok(!JSON.stringify(view).includes('private'));
  }
  assert.equal(row.bodyParsed.members[0].password,'private');
  assert.equal(protect(row).bodyParsed.amount,3);
});
