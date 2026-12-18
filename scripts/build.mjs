import { spawnSync } from 'node:child_process';

const isPreview = process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview';
const isProduction = process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production';
const npmExec = process.platform === 'win32' ? 'npx.cmd' : 'npx';

// Preview builds intentionally never run database migrations. They are isolated deployments,
// and production-only database credentials should not be copied into Preview environments.
if (!isPreview) {
  if (isProduction && (!process.env.DATABASE_URL || !process.env.DIRECT_URL)) {
    console.error('Production build requires DATABASE_URL and DIRECT_URL to run Prisma migrations.');
    process.exit(1);
  }
  if (isProduction) {
    const status = spawnSync(npmExec, ['prisma', 'migrate', 'status'], { encoding: 'utf8', env: process.env });
    const statusText = `${status.stdout ?? ''}\n${status.stderr ?? ''}`;
    const blockedSmsMigration = '20261218100000_sms_providers_compliance';
    if (statusText.includes(blockedSmsMigration) && /failed migration|migration.*failed/i.test(statusText)) {
      console.warn(`Resolving the previously failed, partially-applied ${blockedSmsMigration} as rolled back before its idempotent retry.`);
      const resolve = spawnSync(npmExec, ['prisma', 'migrate', 'resolve', '--rolled-back', blockedSmsMigration], { stdio: 'inherit', env: process.env });
      if (resolve.error) throw resolve.error;
      if (resolve.status !== 0) process.exit(resolve.status ?? 1);
    }
  }
  const migrate = spawnSync(npmExec, ['prisma', 'migrate', 'deploy'], { stdio: 'inherit', env: process.env });
  if (migrate.error) throw migrate.error;
  if (migrate.status !== 0) process.exit(migrate.status ?? 1);
} else {
  console.log('Preview deployment: skipping prisma migrate deploy (migrations run on production only).');
}

const next = spawnSync(npmExec, ['next', 'build'], { stdio: 'inherit', env: process.env });
if (next.error) throw next.error;
process.exit(next.status ?? 1);
