export type SenderQuotaInput = { dailyLimit: number; hourlyLimit: number; dailySent: number; hourlySent: number; warmupStartedAt?: Date | null; now?: Date };
export function effectiveDailyLimit({ dailyLimit, warmupStartedAt, now = new Date() }: Pick<SenderQuotaInput, 'dailyLimit' | 'warmupStartedAt' | 'now'>) {
  if (!warmupStartedAt) return dailyLimit;
  const days = Math.max(0, Math.floor((now.getTime() - warmupStartedAt.getTime()) / 86_400_000));
  const multiplier = [0.1, 0.2, 0.35, 0.5, 0.7, 0.85, 1][Math.min(days, 6)]!;
  return Math.max(1, Math.floor(dailyLimit * multiplier));
}
export function withinQuota(input: SenderQuotaInput) {
  return input.dailySent < effectiveDailyLimit(input) && input.hourlySent < input.hourlyLimit;
}
