import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { UpdatePreferencesDto } from './dto/notification.dto';
import { MUTABLE_TYPES } from './notification-types';

@Injectable()
export class PreferencesService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string) {
    const p = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    return { push: p?.push ?? true, email: p?.email ?? true, mutedTypes: p?.mutedTypes ?? [], mutableTypes: MUTABLE_TYPES };
  }

  async update(userId: string, dto: UpdatePreferencesDto) {
    const data = { ...(dto.push !== undefined && { push: dto.push }), ...(dto.email !== undefined && { email: dto.email }), ...(dto.mutedTypes !== undefined && { mutedTypes: [...new Set(dto.mutedTypes)] }) };
    await this.prisma.notificationPreference.upsert({ where: { userId }, update: data, create: { userId, ...data } });
    return this.get(userId);
  }
}
