import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';
import { ErrorCode } from '../constants/error-codes';

interface ErrorBody {
  status: number;
  code: string;
  message: string;
  details: unknown[];
}

const STATUS_CODE_MAP: Record<number, ErrorCode> = {
  400: ErrorCode.BAD_REQUEST,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  409: ErrorCode.CONFLICT,
  413: ErrorCode.PAYLOAD_TOO_LARGE,
  429: ErrorCode.RATE_LIMITED,
  503: ErrorCode.SERVICE_UNAVAILABLE,
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const body = this.toErrorBody(exception);

    if (body.status >= 500) {
      // Full detail goes to logs only, never to the client.
      this.logger.error(
        { err: exception, method: req.method, url: req.url },
        'Unhandled exception',
      );
    }

    res.status(body.status).json({
      success: false,
      message: body.message,
      error: { code: body.code, details: body.details },
    });
  }

  private toErrorBody(exception: unknown): ErrorBody {
    if (exception instanceof ThrottlerException) {
      return this.simple(429, ErrorCode.RATE_LIMITED, 'Too many requests, please try again later');
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const obj = typeof response === 'object' && response !== null ? (response as Record<string, any>) : {};
      const code =
        typeof obj.code === 'string' ? obj.code : (STATUS_CODE_MAP[status] ?? ErrorCode.BAD_REQUEST);
      const details = Array.isArray(obj.details) ? obj.details : [];
      let message = typeof response === 'string' ? response : (obj.message ?? exception.message);
      if (Array.isArray(message)) message = message.join('; ');
      return { status, code, message, details };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002':
          return this.simple(409, ErrorCode.CONFLICT, 'A record with these values already exists');
        case 'P2025':
          return this.simple(404, ErrorCode.NOT_FOUND, 'Resource not found');
        case 'P2003':
          return this.simple(409, ErrorCode.CONFLICT, 'Operation conflicts with related records');
        default:
          break;
      }
    }

    // Body-parser errors (payload too large, malformed JSON) carry a status.
    const maybe = exception as { status?: number; type?: string };
    if (maybe?.type === 'entity.too.large') {
      return this.simple(413, ErrorCode.PAYLOAD_TOO_LARGE, 'Request body too large');
    }
    if (maybe?.type === 'entity.parse.failed') {
      return this.simple(400, ErrorCode.BAD_REQUEST, 'Malformed request body');
    }

    return this.simple(
      HttpStatus.INTERNAL_SERVER_ERROR,
      ErrorCode.INTERNAL_ERROR,
      'Internal server error',
    );
  }

  private simple(status: number, code: string, message: string): ErrorBody {
    return { status, code, message, details: [] };
  }
}
