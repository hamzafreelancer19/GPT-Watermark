import { redirect } from 'next/navigation';

export default async function LegacyLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const query = next ? `?next=${encodeURIComponent(next)}` : '';
  redirect(`/sign-in${query}`);
}
