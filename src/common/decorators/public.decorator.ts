import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
/** Marks a route as reachable without authentication. Everything else requires a valid access token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const OPTIONAL_AUTH_KEY = 'optionalAuth';
/** Public route that still identifies the caller when a valid Bearer token is sent (invalid tokens are rejected). */
export const OptionalAuth = () => (target: object, key?: string | symbol, descriptor?: PropertyDescriptor) => {
  SetMetadata(IS_PUBLIC_KEY, true)(target, key as string, descriptor as PropertyDescriptor);
  SetMetadata(OPTIONAL_AUTH_KEY, true)(target, key as string, descriptor as PropertyDescriptor);
};
