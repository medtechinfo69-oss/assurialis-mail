import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { z } from 'zod';
import { compare } from 'bcryptjs';
import { prisma } from '@/lib/prisma';

const credentialSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(200),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: { strategy: 'jwt', maxAge: 60 * 60 * 10 },
  pages: { signIn: '/login' },
  providers: [
    Credentials({
      name: 'Admin Assurialis',
      credentials: {
        email: { label: 'Adresse e-mail', type: 'email' },
        password: { label: 'Mot de passe', type: 'password' },
      },
      async authorize(rawCredentials) {
        const input = credentialSchema.safeParse(rawCredentials);
        if (!input.success) return null;
        const email = input.data.email.trim().toLowerCase();
        const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
        if (!adminEmail || email !== adminEmail) return null;
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user || !user.isActive) return null;
        const passwordIsValid = await compare(input.data.password, user.passwordHash);
        if (!passwordIsValid) return null;

        return { id: user.id, email: user.email, name: user.name ?? 'Administrateur Assurialis' };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) token.sub = user.id;
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
