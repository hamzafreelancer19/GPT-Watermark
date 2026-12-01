import { redirect } from 'next/navigation';

export default async function LegacyRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; ref?: string }>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  if (params.next) query.set('next', params.next);
  if (params.ref) query.set('ref', params.ref);
  const serialized = query.toString();
  const suffix = serialized ? `?${serialized}` : '';
  redirect(`/sign-up${suffix}`);
}
