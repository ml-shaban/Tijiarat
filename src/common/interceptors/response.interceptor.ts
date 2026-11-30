import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, map } from 'rxjs';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator';
import { Paginated } from '../utils/paginated';

export interface ApiEnvelope<T = unknown> {
  success: true;
  message: string;
  data: T;
  meta: Record<string, unknown>;
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<ApiEnvelope> {
    const message =
      this.reflector.get<string>(RESPONSE_MESSAGE_KEY, context.getHandler()) ??
      'Request completed successfully';

    return next.handle().pipe(
      map((value) => {
        if (value instanceof Paginated) {
          return { success: true as const, message, data: value.items, meta: { ...value.meta } };
        }
        return { success: true as const, message, data: value ?? null, meta: {} };
      }),
    );
  }
}
