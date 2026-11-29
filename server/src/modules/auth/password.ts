// Parola özeti: production'da Argon2id (OWASP: m=19 MiB, t=2, p=1).
// `argon2` paketi kurulamayan ortamlarda (yerel test) bellek-sert scrypt
// kullanılır. Özet dizgisi algoritmayı taşır; girişte otomatik yükseltilir.
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { optionalImport } from '../../lib/util.ts';

export interface PasswordHasher {
  algorithm: 'argon2id' | 'scrypt';
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  needsRehash(hash: string): boolean;
  dummyVerify(password: string): Promise<void>;
}

interface Argon2Module {
  argon2id: number;
  hash(password: string, options: object): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  needsRehash(hash: string, options: object): boolean;
}

const ARGON2 = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

function scrypt(password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number; maxmem: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCallback(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key))));
}

const prepare = (password: string) => password.normalize('NFKC');

export async function createPasswordHasher(preferred: 'argon2id' | 'scrypt', scryptLn = 15): Promise<PasswordHasher> {
  const argon2 = preferred === 'argon2id' ? await optionalImport<Argon2Module>('argon2') : null;
  if (preferred === 'argon2id' && !argon2) throw new Error('PASSWORD_HASHER=argon2id fakat `argon2` paketi yüklenemedi.');
  const params = { ln: scryptLn, r: 8, p: 3, keylen: 32 };
  const scryptOptions = (ln: number, r: number, p: number) => ({ N: 2 ** ln, r, p, maxmem: 256 * 2 ** ln * r });

  async function scryptHash(password: string) {
    const salt = randomBytes(16);
    const key = await scrypt(prepare(password), salt, params.keylen, scryptOptions(params.ln, params.r, params.p));
    return `$scrypt$ln=${params.ln},r=${params.r},p=${params.p}$${salt.toString('base64')}$${key.toString('base64')}`;
  }

  async function scryptVerify(hash: string, password: string) {
    const [, , paramStr = '', saltB64 = '', keyB64 = ''] = hash.split('$');
    const p = Object.fromEntries(paramStr.split(',').map((kv) => kv.split('=')).map(([k, v]) => [k, Number(v)]));
    if (!p.ln || !p.r || !p.p) return false;
    const expected = Buffer.from(keyB64, 'base64');
    const actual = await scrypt(prepare(password), Buffer.from(saltB64, 'base64'), expected.length, scryptOptions(p.ln, p.r, p.p));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  const hasher: PasswordHasher = {
    algorithm: argon2 ? 'argon2id' : 'scrypt',
    async hash(password) {
      if (argon2) return argon2.hash(prepare(password), { type: argon2.argon2id, ...ARGON2 });
      return scryptHash(password);
    },
    async verify(hash, password) {
      try {
        if (hash.startsWith('$argon2')) return argon2 ? await argon2.verify(hash, prepare(password)) : false;
        if (hash.startsWith('$scrypt$')) return await scryptVerify(hash, password);
        return false;
      } catch {
        return false;
      }
    },
    needsRehash(hash) {
      if (argon2) return !hash.startsWith('$argon2id$') || argon2.needsRehash(hash, ARGON2);
      return !hash.startsWith(`$scrypt$ln=${params.ln},r=${params.r},p=${params.p}$`);
    },
    async dummyVerify(password) {
      dummy ??= await hasher.hash('vela-glow-tree-zamanlama-esitleyici');
      await hasher.verify(dummy, password);
    },
  };
  let dummy: string | undefined;
  return hasher;
}
