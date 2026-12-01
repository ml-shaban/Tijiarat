import { rejectNullBytes } from './reject-null-bytes';

const run = (url: string, body?: unknown) => {
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  rejectNullBytes({ url, body } as never, res, next);
  return { res, next };
};

describe('rejectNullBytes', () => {
  it.each([
    ['/api/v1/listings/%00', undefined],
    ['/api/v1/search?q=a%00b', undefined],
    ['/api/v1/x', { a: 'b\u0000' }],
    ['/api/v1/x', { nested: [{ deep: 'x\u0000y' }] }],
    ['/api/v1/x', { 'ke\u0000y': 1 }],
  ])('rejects %s', (url, body) => {
    const { res, next } = run(url, body);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(next).not.toHaveBeenCalled();
  });

  it.each([['/api/v1/search?q=%E0%A4%A', undefined], ['/api/v1/x', { a: 'fine', n: 1, l: [1, 'two'], z: null }], ['/api/v1/x', undefined]])('lets %s through', (url, body) => {
    const { next } = run(url, body);
    expect(next).toHaveBeenCalled();
  });
});
