import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) throw new Error('Renseignez ADMIN_EMAIL et ADMIN_PASSWORD avant de créer l’administrateur.');
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) throw new Error('AUTH_SECRET doit contenir au moins 32 caractères.');

  const passwordHash = await hash(password, 12);
  await prisma.user.upsert({
    where: { email },
    update: { passwordHash, totpSecret: null, isActive: true, name: 'Administrateur Assurialis' },
    create: { email, passwordHash, totpSecret: null, name: 'Administrateur Assurialis' },
  });
  await prisma.tag.createMany({
    data: [
      { name: 'Particuliers', color: '#0FA3B1' },
      { name: 'Professionnels', color: '#1A467F' },
      { name: 'À rappeler', color: '#E8A33A' },
    ],
    skipDuplicates: true,
  });
  const campaignName = 'Démo — Votre assurance habitation';
  if (!await prisma.campaign.findFirst({ where: { name: campaignName } })) {
    await prisma.campaign.create({ data: {
      name: campaignName,
      subject: 'Votre logement mérite une protection à la hauteur',
      preheader: 'Découvrez les garanties adaptées à votre quotidien.',
      status: 'DRAFT',
    } });
  }
  console.log(`Administrateur prêt : ${email}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
