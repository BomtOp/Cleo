import type { Metadata } from 'next';
import { type PublicEvent, rupees } from '@cleo/shared/preview';
import Page from '@cleo/shared/screens/public-event';
import { day, peek, preview } from '@/lib/preview';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const e = await peek<PublicEvent>(`/public/events/${encodeURIComponent(slug)}`);
  return e ? preview(e.name, `${day(e.starts_at)}, by ${e.club}. ${e.price ? rupees(e.price) : 'Free'}. ${e.summary}`.slice(0, 200), `/e/${slug}`, slug) : {};
}
export default Page;
