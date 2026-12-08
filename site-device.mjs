import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';

const wire = (value) => Buffer.from(JSON.stringify(value), 'utf8');
const hash = (value) => createHash('sha256').update(wire(value)).digest('hex');

const operations = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  cmp: (a, b) => BigInt(a > b) - BigInt(a < b),
  div: (a, b) => a / b,
};

export function createDevice({ integerBits, nativeOps, wideUnits, wideSlots }, rates) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const jobs = new Map();
  const bound = 1n << BigInt(integerBits - 1);

  function begin(manifest) {
    if (!manifest || typeof manifest.job !== 'string' || !manifest.job) {
      throw new Error('工单没有标识');
    }
    const manifestTag = hash(manifest);
    const previous = jobs.get(manifest.job);
    if (previous) {
      if (previous.manifestTag !== manifestTag) throw new Error('工单与原封套不符');
      throw new Error('已经受理，请领取原回执');
    }
    const entry = { manifestTag };
    jobs.set(manifest.job, entry);
    const resident = new Map();
    const issued = new Set();
    const journal = [];
    let freeNative = nativeOps;
    let freeWide = wideUnits;
    let finalized = false;

    function live() {
      if (finalized) throw new Error('设备工单已关单');
    }

    function read(operand) {
      if (Object.hasOwn(operand, 'literal') && /^-?\d+$/.test(operand.literal)) {
        return BigInt(operand.literal);
      }
      if (!resident.has(operand.handle)) throw new Error('找不到操作数');
      return resident.get(operand.handle).value;
    }

    function execute(action) {
      live();
      const { lane, op, args, handle } = action;
      if (!['native', 'wide'].includes(lane) || !Object.hasOwn(operations, op)
          || !Array.isArray(args) || args.length !== 2 || typeof handle !== 'string'
          || !handle || issued.has(handle)) {
        throw new Error('设备操作格式错误');
      }
      const [a, b] = args.map(read);
      const result = operations[op](a, b);
      if (lane === 'native') {
        if (freeNative < 1) throw new Error('原生指令已用尽');
        if ([a, b, result].some((n) => n < -bound || n >= bound)) {
          throw new Error('整数宽度不足');
        }
        freeNative -= 1;
      } else {
        if (freeWide < rates[op]) throw new Error('扩展处理额度不足');
        if ([...resident.values()].filter((slot) => slot.lane === 'wide').length >= wideSlots) {
          throw new Error('扩展寄存器无空槽');
        }
        freeWide -= rates[op];
      }
      issued.add(handle);
      resident.set(handle, { lane, value: result });
      journal.push({ ...structuredClone(action), result: result.toString(), freeNative, freeWide });
      return result.toString();
    }

    function release(handle) {
      live();
      if (!resident.delete(handle)) throw new Error('寄存器未在用');
      journal.push({ release: handle });
    }

    function finish(fields) {
      live();
      const result = Object.fromEntries(Object.entries(fields).map(([name, handle]) => {
        if (!resident.has(handle)) throw new Error('字段无设备结果');
        return [name, { handle, integer: resident.get(handle).value.toString() }];
      }));
      const payload = { manifestTag, job: manifest.job, result, journal: structuredClone(journal) };
      entry.receipt = { payload, signature: sign(null, wire(payload), privateKey).toString('hex') };
      finalized = true;
      return structuredClone(entry.receipt);
    }

    return { execute, release, finish };
  }

  function takeReceipt(job) {
    const receipt = jobs.get(job)?.receipt;
    if (!receipt) throw new Error('没有办理完成的回执');
    return structuredClone(receipt);
  }

  return { begin, takeReceipt, publicKey };
}

export function verifies({ payload, signature }, manifest, publicKey) {
  return payload.manifestTag === hash(manifest)
    && verify(null, wire(payload), publicKey, Buffer.from(signature, 'hex'));
}
