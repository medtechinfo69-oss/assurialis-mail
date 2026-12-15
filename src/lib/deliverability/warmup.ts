export type WarmupSettings = {
  warmupEnabled: boolean;
  warmupStartedAt: Date | string | null;
  dailyLimits: number[];
  hourlyLimit: number;
};

export function getWarmupLimits(settings: WarmupSettings, now = new Date()) {
  if (!settings.warmupEnabled) {
    return { dayIndex: null, dailyLimit: null as number | null, hourlyLimit: settings.hourlyLimit, started: Boolean(settings.warmupStartedAt) };
  }
  const limits = settings.dailyLimits.length ? settings.dailyLimits : [200];
  if (!settings.warmupStartedAt) return { dayIndex: 0, dailyLimit: limits[0]!, hourlyLimit: Math.min(settings.hourlyLimit, limits[0]!), started: false };
  const start = new Date(settings.warmupStartedAt);
  const dayIndex = Math.max(0, Math.floor((now.getTime() - start.getTime()) / 86_400_000));
  const dailyLimit = limits[Math.min(dayIndex, limits.length - 1)]!;
  return { dayIndex, dailyLimit, hourlyLimit: Math.min(settings.hourlyLimit, dailyLimit), started: true };
}

export function validateWarmupLimits(limits: number[]) {
  if (limits.length < 3 || limits.length > 14) return 'Indiquez entre 3 et 14 paliers.';
  if (limits.some((limit) => !Number.isInteger(limit) || limit < 1 || limit > 1_000_000)) return 'Chaque palier doit être un entier entre 1 et 1 000 000.';
  if (limits.some((limit, index) => index > 0 && limit < limits[index - 1]!)) return 'Les paliers doivent rester croissants ou égaux.';
  return null;
}
