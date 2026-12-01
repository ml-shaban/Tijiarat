import { ModerationService } from './moderation.service';

const make = (target: { id: string; role: string; status: string } | null) => {
  const prisma: any = { user: { findFirst: jest.fn().mockResolvedValue(target), update: jest.fn() }, $transaction: jest.fn(), userSession: { updateMany: jest.fn() }, moderationAction: { create: jest.fn().mockResolvedValue({}) } };
  const audit: any = { log: jest.fn() };
  const events: any = { emit: jest.fn() };
  return { svc: new ModerationService(prisma, audit, events), prisma, events };
};
const actor = (role: 'MODERATOR' | 'ADMIN' | 'SUPER_ADMIN') => ({ id: 'actor', role });

describe('ModerationService hierarchy', () => {
  it.each([
    ['MODERATOR', 'MODERATOR'], ['MODERATOR', 'ADMIN'], ['ADMIN', 'ADMIN'], ['ADMIN', 'SUPER_ADMIN'],
  ] as const)('%s cannot act against %s', async (a, t) => {
    const { svc } = make({ id: 'target', role: t, status: 'ACTIVE' });
    await expect(svc.warn(actor(a), 'target', 'reason here')).rejects.toMatchObject({ status: 403 });
  });

  it('cannot act against yourself', async () => {
    const { svc } = make({ id: 'actor', role: 'USER', status: 'ACTIVE' });
    await expect(svc.warn(actor('ADMIN'), 'actor', 'reason here')).rejects.toMatchObject({ status: 403 });
  });

  it('moderators can warn plain users and the event is emitted', async () => {
    const { svc, events } = make({ id: 'target', role: 'USER', status: 'ACTIVE' });
    await svc.warn(actor('MODERATOR'), 'target', 'be nice please');
    expect(events.emit).toHaveBeenCalledWith('user.warned', { userId: 'target', reason: 'be nice please' });
  });

  it('suspend computes the end date, and refuses banned accounts', async () => {
    const ok = make({ id: 't', role: 'USER', status: 'ACTIVE' });
    await ok.svc.suspend(actor('MODERATOR'), 't', 'reason here', 2);
    const until = ok.events.emit.mock.calls[0][1].until as Date;
    expect(Math.round((until.getTime() - Date.now()) / 3_600_000)).toBe(48);
    const banned = make({ id: 't', role: 'USER', status: 'BANNED' });
    await expect(banned.svc.suspend(actor('ADMIN'), 't', 'reason here', 2)).rejects.toMatchObject({ status: 409 });
  });
});
