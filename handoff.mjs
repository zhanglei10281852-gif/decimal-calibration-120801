import { createHash } from 'node:crypto';
import { verifies } from './site-device.mjs';

const signatureId = ({ payload, signature }) => createHash('sha256')
  .update(JSON.stringify(payload)).update(signature).digest('hex');

export function reviewDesk(authorities) {
  const byDevice = new Map(Object.entries(authorities));
  const sealed = new Map();
  const ledger = [];

  function lodge(device, manifest, receipt) {
    const publicKey = byDevice.get(device);
    if (!publicKey || !verifies(receipt, manifest, publicKey)) throw new Error('站点回执无效');
    const id = signatureId(receipt);
    const existing = sealed.get(id);
    if (existing) return structuredClone(existing);
    if (manifest.previous !== null) {
      const prior = sealed.get(manifest.previous);
      if (!prior || prior.batch !== manifest.batch || prior.sheet !== manifest.sheet) {
        throw new Error('接手单没有同批条款的上游凭据');
      }
    }
    const entry = { id, batch: manifest.batch, sheet: manifest.sheet, device, previous: manifest.previous };
    sealed.set(id, entry);
    ledger.push(entry);
    return structuredClone(entry);
  }

  return { lodge, lookup: (id) => structuredClone(sealed.get(id)), ledger };
}

export function readingPort(values, limit, permitted = Object.keys(values)) {
  let consumed = 0;
  const history = [];
  const allowed = new Set(permitted);
  return {
    get(name) {
      if (!allowed.has(name) || !Object.hasOwn(values, name)) throw new Error('设备没有该类原读数');
      if (consumed >= limit) throw new Error('接手窗口的原读数次数已用完');
      consumed++;
      history.push(name);
      return values[name];
    },
    history,
  };
}

export function packingPort(limit) {
  const bags = new Map();

  function close(batch, payload) {
    if (!batch || !Array.isArray(payload)) throw new Error('缺少实际接手包');
    const labels = payload.map(({ name }) => name);
    if (labels.some((name) => typeof name !== 'string' || !name)) throw new Error('封包量需具名');
    if (new Set(labels).size !== labels.length || payload.length > limit) throw new Error('封包位置不足');
    const serialized = JSON.stringify(payload);
    if (bags.has(batch) && bags.get(batch) !== serialized) throw new Error('同批移动台已经封包');
    bags.set(batch, serialized);
    return JSON.parse(serialized);
  }

  function collect(batch) {
    if (!bags.has(batch)) throw new Error('尚无该批包件');
    return JSON.parse(bags.get(batch));
  }

  return { close, collect };
}
