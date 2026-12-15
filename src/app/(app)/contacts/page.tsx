import { ContactsWorkspace } from '@/components/contacts/contacts-workspace';

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const params = await searchParams;
  return <ContactsWorkspace openNew={params.new === '1'} />;
}
