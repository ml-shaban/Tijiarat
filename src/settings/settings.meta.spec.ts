import { SETTING_DEFAULTS, SETTING_META, SettingKey, SettingsService } from './settings.service';

describe('settings metadata', () => {
  const svc = new SettingsService({} as never);
  const keys = Object.keys(SETTING_DEFAULTS) as SettingKey[];

  it('describes every setting, and its default satisfies its own rules', () => {
    for (const k of keys) {
      expect(SETTING_META[k].description.length).toBeGreaterThan(5);
      expect(svc.validate(k, SETTING_DEFAULTS[k])).toBeNull();
    }
  });

  it('rejects wrong types, fractions and out-of-range numbers', () => {
    expect(svc.validate('listing.expiryDays', '30')).toMatch(/number/);
    expect(svc.validate('listing.expiryDays', 1.5)).toMatch(/whole/);
    expect(svc.validate('listing.expiryDays', 0)).toMatch(/at least/);
    expect(svc.validate('listing.expiryDays', 366)).toMatch(/at most/);
    expect(svc.validate('listing.requireReview', 'yes')).toMatch(/boolean/);
    expect(svc.validate('listing.requireReview', false)).toBeNull();
  });

  it('only recognises real keys (not prototype properties)', () => {
    expect(svc.isKey('listing.expiryDays')).toBe(true);
    expect(svc.isKey('constructor')).toBe(false);
    expect(svc.isKey('__proto__')).toBe(false);
  });
});
