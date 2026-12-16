import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isDisposableEmail, isRoleAddress, isValidEmail, normalizeEmail } from '@/lib/contacts';
import { dispatchWelcomeAutomationsForContact } from '@/lib/automation-runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function readValue(data: Record<string, unknown> | FormData, key: string): string {
  if (data instanceof FormData) {
    const val = data.get(key);
    return typeof val === 'string' ? val.trim() : '';
  }
  const val = data[key];
  return typeof val === 'string' ? val.trim() : val === true ? 'true' : '';
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const raw: Record<string, unknown> | FormData = isJson
    ? (await request.json().catch(() => ({}))) as Record<string, unknown>
    : await request.formData().catch(() => new FormData());

  // Honeypot anti-spam trap
  if (readValue(raw, 'website')) {
    return NextResponse.json({ ok: true, message: 'Merci.' });
  }

  const slug = readValue(raw, 'slug').toLowerCase();
  const email = normalizeEmail(readValue(raw, 'email'));
  const prenom = readValue(raw, 'prenom').slice(0, 120);
  const nom = readValue(raw, 'nom').slice(0, 120);
  const consentVal = readValue(raw, 'consent');
  const hasConsent = consentVal === 'true' || consentVal === 'on' || consentVal === '1';

  if (!slug || !isValidEmail(email) || isDisposableEmail(email)) {
    return NextResponse.json({ error: 'Veuillez renseigner une adresse e-mail valide.' }, { status: 422 });
  }
  if (!hasConsent) {
    return NextResponse.json({ error: 'Votre consentement explicite est requis.' }, { status: 422 });
  }

  const form = await prisma.signupForm.findUnique({ where: { slug } });
  if (!form || !form.enabled) {
    return NextResponse.json({ error: 'Ce formulaire n’est plus actif.' }, { status: 404 });
  }

  const now = new Date();
  const recentDup = await prisma.signupSubmission.findFirst({
    where: {
      formId: form.id,
      email,
      createdAt: { gte: new Date(now.getTime() - 30_000) },
    },
    select: { id: true },
  });
  if (recentDup) {
    if (!isJson) {
      return NextResponse.redirect(new URL(`/forms/${encodeURIComponent(form.slug)}?ok=1`, request.url), { status: 303 });
    }
    return NextResponse.json({ ok: true, duplicate: true, message: form.successMessage });
  }

  const existing = await prisma.contact.findUnique({ where: { email }, select: { id: true, status: true } });
  const contact = existing
    ? await prisma.contact.update({
        where: { id: existing.id },
        data: {
          ...(prenom ? { prenom } : {}),
          ...(nom ? { nom } : {}),
          // Never silently overwrite consent proof of unsubscribed/complained contacts.
          ...(existing.status === 'ACTIVE'
            ? { consentSource: `formulaire:${form.slug}`, consentAt: now }
            : {}),
        },
      })
    : await prisma.contact.create({
        data: {
          email,
          prenom,
          nom,
          status: 'ACTIVE',
          consentSource: `formulaire:${form.slug}`,
          consentAt: now,
          isRoleAddress: isRoleAddress(email),
        },
      });

  if (form.listId) {
    await prisma.contactListMember.upsert({
      where: { contactId_listId: { contactId: contact.id, listId: form.listId } },
      create: { contactId: contact.id, listId: form.listId },
      update: {},
    }).catch(() => null);
  }

  await prisma.$transaction([
    prisma.signupSubmission.create({
      data: { formId: form.id, contactId: contact.id, email, prenom, nom },
    }),
    prisma.signupForm.update({
      where: { id: form.id },
      data: { submissionsCount: { increment: 1 } },
    }),
    prisma.activityLog.create({
      data: {
        actor: 'public-form',
        action: 'form.submission',
        entity: 'SignupForm',
        entityId: form.id,
        metadata: { email, slug: form.slug },
      },
    }),
  ]);

  // Actually send enabled CONTACT_CREATED welcome automations via active SMTP (zero fake counters).
  after(async () => {
    await dispatchWelcomeAutomationsForContact({
      email,
      prenom,
      nom,
      listId: form.listId,
    }).catch((err) => console.warn('Welcome dispatch failed:', err instanceof Error ? err.message : 'unknown'));
  });

  if (!isJson) {
    return NextResponse.redirect(new URL(`/forms/${encodeURIComponent(form.slug)}?ok=1`, request.url), { status: 303 });
  }
  return NextResponse.json({ ok: true, message: form.successMessage });
}
