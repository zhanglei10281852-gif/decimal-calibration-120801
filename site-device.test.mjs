import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDevice, verifies } from './site-device.mjs';

const config = JSON.parse(await readFile(new URL('station.json', import.meta.url), 'utf8'));
const literal = (value) => ({ literal: String(value) });
const action = (lane, op, handle, a, b) => ({ lane, op, handle, args: [literal(a), literal(b)] });

test('同一乘积在两档设备上的可办条件不同', () => {
  const request = action('native', 'mul', 'out', 1000, 40);
  const compact = createDevice(config.compact, config.rates).begin({ job: 'a' });
  const service = createDevice(config.service, config.rates).begin({ job: 'a' });
  assert.throws(() => compact.execute(request), /宽度/);
  assert.equal(service.execute(request), '40000');
  assert.equal(compact.execute({ ...request, lane: 'wide' }), '40000');
  assert.throws(() => compact.execute(action('wide', 'add', 'other', 1, 1)), /空槽/);
  compact.release('out');
  assert.equal(compact.execute(action('wide', 'add', 'other', 1, 1)), '2');
});

test('设备取回原回执，不接受替换封套或更改账本', () => {
  const device = createDevice(config.compact, config.rates);
  const manifest = { job: 'a', rules: 'sheet-red', reading: '32.00' };
  const order = device.begin(manifest);
  order.execute(action('native', 'add', 'out', 32, 1));
  const receipt = order.finish({ demo: 'out' });
  assert.deepEqual(device.takeReceipt('a'), receipt);
  assert.throws(() => device.begin(manifest), /原回执/);
  assert(!verifies(receipt, { ...manifest, reading: '33.00' }, device.publicKey));
  assert(verifies(receipt, manifest, device.publicKey));
  receipt.payload.result.demo.integer = '34';
  assert(!verifies(receipt, manifest, device.publicKey));
});

test('同一组宽运算的两种安排留下不同可领取字段', () => {
  function receipt(side) {
    const device = createDevice(config.workbench, config.rates);
    const manifest = { job: 'wide-1', readings: ['2041', '3', '100'] };
    const task = device.begin(manifest);
    task.execute(action('wide', 'mul', 'factor', 2041, 100));
    task.execute({
      lane: 'wide', op: side === 'forward' ? 'add' : 'sub', handle: 'field',
      args: [{ handle: 'factor' }, literal(3)],
    });
    assert.throws(() => task.execute(action('wide', 'add', 'other', 40000, 40000)), /空槽/);
    const receipt = task.finish({ [side]: 'field' });
    assert(verifies(receipt, manifest, device.publicKey));
    return receipt.payload;
  }
  const forward = receipt('forward');
  const reverse = receipt('reverse');
  assert.deepEqual(forward.result, { forward: { handle: 'field', integer: '204103' } });
  assert.deepEqual(reverse.result, { reverse: { handle: 'field', integer: '204097' } });
  assert.equal(forward.journal.at(-1).freeWide, reverse.journal.at(-1).freeWide);
});
