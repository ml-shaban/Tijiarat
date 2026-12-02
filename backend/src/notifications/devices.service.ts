import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { RegisterDeviceDto } from './dto/notification.dto';

@Injectable()
export class DevicesService {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService) {}

  /** Idempotent. A token seen under another account (shared phone, re-login) moves to the current user. */
  async register(userId: string, dto: RegisterDeviceDto) {
    const d = await this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      update: { userId, platform: dto.platform, deviceName: dto.deviceName ?? null, appVersion: dto.appVersion ?? null, lastSeenAt: new Date() },
      create: { userId, token: dto.token, platform: dto.platform, deviceName: dto.deviceName, appVersion: dto.appVersion },
    });
    // keep only the most recently used devices
    const max = await this.settings.get('devices.maxPerUser');
    const extra = await this.prisma.deviceToken.findMany({ where: { userId }, orderBy: { lastSeenAt: 'desc' }, skip: max, select: { id: true } });
    if (extra.length) await this.prisma.deviceToken.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
    return { id: d.id, platform: d.platform, deviceName: d.deviceName, lastSeenAt: d.lastSeenAt };
  }

  async list(userId: string) {
    const rows = await this.prisma.deviceToken.findMany({ where: { userId }, orderBy: { lastSeenAt: 'desc' } });
    return rows.map((d) => ({ id: d.id, platform: d.platform, deviceName: d.deviceName, appVersion: d.appVersion, lastSeenAt: d.lastSeenAt }));
  }

  async unregister(userId: string, token: string) {
    return { removed: (await this.prisma.deviceToken.deleteMany({ where: { userId, token } })).count };
  }
}
