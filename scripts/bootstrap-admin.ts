import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) throw new Error('Définissez ADMIN_EMAIL et ADMIN_PASSWORD.');
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) throw new Error('AUTH_SECRET doit contenir au moins 32 caractères.');
  const prisma = new PrismaClient();
  try {
    await prisma.user.upsert({
      where: { email },
      update: { passwordHash: await hash(password, 12), totpSecret: null, isActive: true, name: 'Administrateur Assurialis' },
      create: { email, passwordHash: await hash(password, 12), totpSecret: null, name: 'Administrateur Assurialis' },
    });
    console.log(`Compte administrateur initialisé pour ${email}.`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
