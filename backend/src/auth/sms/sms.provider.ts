export const SMS_PROVIDER = Symbol('SMS_PROVIDER');

/** Implement this for a real gateway (Jazz, Telenor, Eocean, ...) and bind it in AuthModule. */
export interface SmsProvider {
  send(to: string, message: string): Promise<void>;
}
