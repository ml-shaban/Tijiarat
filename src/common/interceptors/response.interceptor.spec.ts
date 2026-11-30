import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { Paginated } from '../utils/paginated';
import { ResponseInterceptor } from './response.interceptor';

const ctx = { getHandler: () => () => undefined } as unknown as ExecutionContext;
const handle = (v: unknown): CallHandler => ({ handle: () => of(v) });

describe('ResponseInterceptor', () => {
  const interceptor = new ResponseInterceptor(new Reflector());

  it('wraps plain values', async () => {
    const out = await lastValueFrom(interceptor.intercept(ctx, handle({ a: 1 })));
    expect(out).toEqual({ success: true, message: 'Request completed successfully', data: { a: 1 }, meta: {} });
  });

  it('turns undefined into null data', async () => {
    const out = await lastValueFrom(interceptor.intercept(ctx, handle(undefined)));
    expect(out.data).toBeNull();
  });

  it('splits Paginated into data and meta', async () => {
    const out = await lastValueFrom(
      interceptor.intercept(ctx, handle(new Paginated([1, 2], { page: 1, limit: 2, total: 5 }))),
    );
    expect(out.data).toEqual([1, 2]);
    expect(out.meta).toEqual({ page: 1, limit: 2, total: 5 });
  });
});
