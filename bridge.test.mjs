import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDevice, verifies } from './site-device.mjs';

const read = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));

test('同一送审单上的十二个独立误差范围及收到的精度凭据', async () => {
  const envelope = await read('bridge-reading.json');
  const evidence = await read('bridge-evidence.json');
  assert.equal(envelope.job, evidence.job);
  assert.equal(envelope.model, evidence.model);
  const count = Object.entries(envelope.readings).reduce((product, [key, { center, error }]) => {
    const precise = BigInt(evidence.readings[key]);
    const lo = BigInt(center) - BigInt(error);
    const hi = BigInt(center) + BigInt(error);
    assert(precise >= lo && precise <= hi);
    return product * (hi - lo + 1n);
  }, 1n);
  assert.equal(count, 127n ** 12n);
});

test('桥路有效中心值高于两种原生字长，扩展设备可签认乘积', async () => {
  const profile = await read('station.json');
  const reading = await read('bridge-reading.json');
  const manifest = { job: reading.job, value: reading.readings.x01.center, model: reading.model };
  const request = { op: 'mul', handle: 'wide-span', args: [{ literal: manifest.value }, { literal: '25000' }] };
  const small = createDevice(profile.compact, profile.rates);
  const smallJob = small.begin(manifest);
  assert.throws(() => smallJob.execute({ ...request, lane: 'native' }), /宽度/);
  const large = createDevice(profile.service, profile.rates);
  const order = large.begin(manifest);
  assert.throws(() => order.execute({ ...request, lane: 'native' }), /宽度/);
  const integer = order.execute({ ...request, lane: 'wide' });
  assert.equal(integer, String(BigInt(manifest.value) * 25000n));
  const receipt = order.finish({ direct: 'wide-span' });
  assert(verifies(receipt, manifest, large.publicKey));
  assert(!verifies(receipt, { ...manifest, model: 'bridge@4' }, large.publicKey));
});
