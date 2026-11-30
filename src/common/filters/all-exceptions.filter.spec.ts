import { ArgumentsHost, BadRequestException, ForbiddenException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { AllExceptionsFilter } from './all-exceptions.filter';

function run(exception: unknown) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'GET', url: '/x' }),
    }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return { status: status.mock.calls[0][0], body: json.mock.calls[0][0] };
}

describe('AllExceptionsFilter', () => {
  it('maps HttpException to the error envelope', () => {
    const { status, body } = run(new ForbiddenException('nope'));
    expect(status).toBe(403);
    expect(body).toEqual({
      success: false,
      message: 'nope',
      error: { code: 'FORBIDDEN', details: [] },
    });
  });

  it('keeps validation code and details', () => {
    const { status, body } = run(
      new BadRequestException({
        message: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: [{ field: 'email', messages: ['bad'] }],
      }),
    );
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toHaveLength(1);
  });

  it('maps Prisma unique violation to 409 without leaking internals', () => {
    const err = new Prisma.PrismaClientKnownRequestError('Unique constraint failed on users_email_key', {
      code: 'P2002',
      clientVersion: 'x',
    });
    const { status, body } = run(err);
    expect(status).toBe(409);
    expect(JSON.stringify(body)).not.toContain('users_email_key');
  });

  it('maps throttling to 429', () => {
    expect(run(new ThrottlerException()).status).toBe(429);
  });

  it('hides unknown errors behind a generic 500', () => {
    const { status, body } = run(new Error('secret db password leaked'));
    expect(status).toBe(500);
    expect(body.message).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('secret');
  });
});
