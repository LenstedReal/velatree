import type { AppConfig } from './config/env.ts';
import type { Database } from './db/types.ts';
import type { Mailer } from './mail/mailer.ts';
import type { RateLimiter } from './http/kit.ts';
import type { Clock, Logger, Sealer } from './lib/util.ts';
import type { PasswordHasher } from './modules/auth/password.ts';
import type { LoginGuard } from './modules/auth/guards.ts';
import type { DodoClient } from './modules/billing/provider.ts';
import type { PushKeys } from './push/webpush.ts';

// Uygulamanın tüm bağımlılıkları tek yerde: test edilebilirlik için enjekte edilir.
export interface Deps {
  config: AppConfig;
  db: Database;
  log: Logger;
  mailer: Mailer;
  hasher: PasswordHasher;
  clock: Clock;
  limiter: RateLimiter;
  loginGuard: LoginGuard;
  sealer: Sealer;
  dodo: DodoClient | null;
  push: PushKeys;
  fetch: typeof fetch;
}
