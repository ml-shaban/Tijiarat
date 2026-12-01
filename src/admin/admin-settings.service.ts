import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ErrorCode } from '../common/constants/error-codes';
import { SettingsService } from '../settings/settings.service';

@Injectable()
export class AdminSettingsService {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  list() { return this.settings.describeAll(); }

  async get(key: string) {
    this.assertKey(key);
    return (await this.settings.describeAll()).find((s) => s.key === key)!;
  }

  async update(actorId: string, key: string, value: unknown, ip?: string | null) {
    const k = this.assertKey(key);
    const problem = this.settings.validate(k, value);
    if (problem) throw new HttpException({ message: problem, code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'value', message: problem }] }, 400);
    const { previous } = await this.settings.set(k, value as number | boolean, actorId);
    await this.audit.log({ actorId, action: 'settings.update', targetType: 'Setting', targetId: key, metadata: { from: previous, to: value } as Prisma.InputJsonValue, ip });
    return this.get(key);
  }

  async reset(actorId: string, key: string, ip?: string | null) {
    const k = this.assertKey(key);
    const { previous } = await this.settings.reset(k);
    await this.audit.log({ actorId, action: 'settings.reset', targetType: 'Setting', targetId: key, metadata: { from: previous } as Prisma.InputJsonValue, ip });
    return this.get(key);
  }

  private assertKey(key: string) {
    if (!this.settings.isKey(key)) throw new NotFoundException({ message: 'Unknown setting', code: ErrorCode.NOT_FOUND });
    return key;
  }
}
