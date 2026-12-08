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

export function readingPort(values, limit) {
  let consumed = 0;
  const history = [];
  return {
    get(name) {
      if (!Object.hasOwn(values, name)) throw new Error('设备没有该类原读数');
      if (consumed >= limit) throw new Error('接手窗口的原读数次数已用完');
      consumed++;
      history.push(name);
      return values[name];
    },
    history,
  };
}
