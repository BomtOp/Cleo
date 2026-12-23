import type { Metadata } from 'next';
import type { News } from '@cleo/shared/preview';
import Page from '@cleo/shared/screens/news';
import { peek, preview } from '@/lib/preview';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const n = await peek<News>(`/public/news/${encodeURIComponent(id)}`);
  return n ? preview(n.title, `${n.club.name}: ${n.body}`.slice(0, 200), `/n/${id}`, n.event?.slug) : {};
}
export default Page;
