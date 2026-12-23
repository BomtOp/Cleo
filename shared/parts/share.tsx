import { date, first, type Handles, HANDLE_SITES, type News, type PosterOf, rupees, type ShareLink, type SiteKey, sitesFor } from '@cleo/shared';
import { useEffect, useState } from 'react';
import { OutLink, Sites } from '@/components/fun';
import { Acts, Btn, Links, Oops, P, Panel, Small } from '@/components/ui';
import { api, copy, openOut, sharePicture, shareText, site, useAct, useApi, useKept, useSheet } from '@/lib/data';
import { useQuery } from '@/lib/route';

type Said = { path: string; text: string; club?: Handles; mine?: Handles; slug?: string };
/** One button for each site, the person's own sites first, then a plain copy. */
function Buttons({ path, text, club, mine, slug }: Said) {
  const sheet = useSheet();
  const url = site() + path;
  const go = (key: SiteKey, open: ((p: { text: string; url: string; club?: Handles }) => string) | null) => (open ? openOut(open({ text, url, club })) : picture());
  const picture = () => sharePicture(`/public/events/${slug}/card.jpg?story=true`, slug!, url);
  const copyWhatsApp = () => api.get<{ text: string }>(`/public/events/${slug}/whatsapp`).then((r) => copy(r.text, 'WhatsApp update copied'), () => copy(`${text} ${url}`, 'Copied'));
  return <>
    <Sites>{sitesFor(mine).filter((s) => s.go || slug).map((s) => <Btn key={s.key} onClick={() => go(s.key, s.go)}>{s.name}</Btn>)}</Sites>
    <Acts>
      <Btn small onClick={() => copy(url, 'Link copied')}>Copy the link</Btn>
      {!!slug && <Btn small onClick={copyWhatsApp}>Copy WhatsApp update</Btn>}
      {!!slug && <Btn small onClick={() => openOut(`${site()}/api/public/events/${slug}/calendar.ics`)}>Add to calendar</Btn>}
      {sheet && <Btn small onClick={() => shareText(text, url)}>More apps</Btn>}
    </Acts>
    {!!slug && <Small>For Instagram you get a picture of the event for your story. Put the link in with a link sticker.{club?.instagram ? ` Tag @${club.instagram}.` : ''}</Small>}
  </>;
}

type Shared = PosterOf & { id: number; slug: string; price: number };
const words = (e: Shared) => `${e.name}, ${date(e.starts_at)}. ${e.price ? `Tickets are ${rupees(e.price)}` : "It's free"}. Come with me:`;
/** Everyone signed in shares their own link, so they can see who came because of them. */
export function ShareEvent({ e, signedIn }: { e: Shared; signedIn: boolean }) {
  const [link, setLink] = useState<ShareLink | null>(null);
  const { act, error, busy } = useAct();
  return <Panel title="Bring your friends">
    {link ? <>
      <P>{link.visits ? `Your link brought ${link.visits} ${link.visits === 1 ? 'person' : 'people'} here, and ${link.joined} got a seat.` : 'This link is yours. Come back to see how many people it brought.'}</P>
      <Buttons path={link.path} text={words(e)} club={link.club_handles} mine={link.my_handles} slug={e.slug} />
      {!Object.keys(link.my_handles).length && <Links><OwnSites /></Links>}</>
    : signedIn ? <><P>Get a link of your own and see how many people it brings.</P><Oops>{error}</Oops><Acts><Btn busy={busy} onClick={() => act(() => api.post<ShareLink>(`/events/${e.id}/share`), setLink)}>Share this event</Btn></Acts></>
    : <Buttons path={`/e/${e.slug}`} text={words(e)} slug={e.slug} />}
  </Panel>;
}
const OwnSites = () => <Btn small href="/me/profile">Add your social handles</Btn>;

/** An announcement has a page and a link of its own. If it's about an event, whoever shares it gets the credit. */
export function ShareNews({ n, signedIn }: { n: News; signedIn: boolean }) {
  const [by, setBy] = useState('');
  useEffect(() => { if (signedIn && n.event) api.post<ShareLink>(`/events/${n.event.id}/share`).then((l) => setBy(`?by=${l.code}`), () => {}); }, [signedIn, n.event?.id]);
  const mine = useApi<Handles>(signedIn && '/me/handles');
  return <Panel title="Pass it on"><Buttons path={`/n/${n.id}${by}`} text={`${n.title} (${n.club.name})`} club={n.club.handles} mine={mine.data} /></Panel>;
}

/** Remember whose link someone came through, count the visit, and hand the code over when they get a seat. */
export function useCameBy(slug: string | undefined) {
  const by = useQuery('by');
  const [kept, keep] = useKept(`cleo.by.${slug}`, '');
  useEffect(() => { if (by && slug) { keep(by); api.post(`/public/share/${encodeURIComponent(by)}/visit`).catch(() => {}); } }, [by, slug]);
  return by || kept;
}

/** Links to someone's own pages elsewhere. */
export const Elsewhere = ({ handles, name }: { handles?: Handles; name?: string }) => {
  const list = HANDLE_SITES.filter(([k]) => handles?.[k]);
  return list.length ? <Links>{list.map(([k, site, url]) => <OutLink key={k} href={url(handles![k]!)}>{name ? `${first(name)} on ${site}` : site}</OutLink>)}</Links> : null;
};
