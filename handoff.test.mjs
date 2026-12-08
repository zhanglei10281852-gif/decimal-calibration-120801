import test from 'node:test';
import assert from 'node:assert/strict';
import { createDevice } from './site-device.mjs';
import { reviewDesk, readingPort, packingPort } from './handoff.mjs';
import { readFile } from 'node:fs/promises';

const profile = { integerBits: 16, nativeOps: 2, wideUnits: 3, wideSlots: 1 };

test('接手单必须指向本批次同条款已经登记的上游设备回执', () => {
  const bench = createDevice(profile, {});
  const centre = createDevice(profile, {});
  const desk = reviewDesk({ bench: bench.publicKey, centre: centre.publicKey });
  const original = { job: 'pass-1', batch: 'b-74', sheet: 'rotor-2', previous: null };
  const proof = bench.begin(original).finish({});
  const registered = desk.lodge('bench', original, proof);
  assert.deepEqual(registered, desk.lodge('bench', original, proof));
  const other = { job: 'pass-2', batch: 'b-77', sheet: 'rotor-2', previous: registered.id };
  assert.throws(() => desk.lodge('centre', other, centre.begin(other).finish({})), /同批条款/);
  const continuation = { ...other, job: 'pass-3', batch: 'b-74' };
  const receipt = centre.begin(continuation).finish({});
  assert.equal(desk.lodge('centre', continuation, receipt).previous, registered.id);
});

test('同一台架的读取受实际额度限制，接手不能重新读完所有开单材料', async () => {
  const request = JSON.parse(await readFile(new URL('handoff.json', import.meta.url), 'utf8'));
  const [, bench] = request.stages;
  const source = readingPort(request.values, bench.readsPerOrder);
  assert.equal(source.get('feeler'), '1100');
  assert.throws(() => source.get('sample'), /次数已用完/);
  assert.deepEqual(source.history, ['feeler']);
});

test('到货才确定的访问档确实禁取封闭的原值', async () => {
  const request = JSON.parse(await readFile(new URL('handoff.json', import.meta.url), 'utf8'));
  const site = request.stages[1].coverage.feelerClosed;
  const source = readingPort(request.values, site.limit, site.read);
  assert.throws(() => source.get('feeler'), /没有该类原读数/);
  assert.equal(source.get('trim'), '2');
  assert.deepEqual(source.history, ['trim']);
});

test('同批次只有一组装车量，分档备件也占同一次封包位置', () => {
  const pack = packingPort(2);
  const first = [{ name: 'left', receipt: 'r1' }, { name: 'right', receipt: 'r1' }];
  const second = [{ name: 'above', receipt: 'r2' }, { name: 'below', receipt: 'r2' }];
  assert.throws(() => pack.close('batch-a', [...first, ...second]), /位置不足/);
  pack.close('batch-a', first);
  assert.deepEqual(pack.collect('batch-a'), first);
  assert.throws(() => pack.close('batch-a', second), /已经封包/);
});
