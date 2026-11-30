import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomToken } from '../common/utils/crypto.util';

@Injectable()
export class PasswordService {
  // OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane).
  private readonly opts = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2.hash(password, this.opts);
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /** Burn the same CPU as a real check so unknown accounts are not distinguishable by timing. */
  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash(randomToken(16));
    await this.verify(await this.dummyHash, password);
  }
}
