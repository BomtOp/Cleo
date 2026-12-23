import { GUESTS, type Speaker, when } from '@cleo/shared';
import { type ReactNode } from 'react';
import { OutLink, Portrait } from '@/components/fun';
import { Good, Links, More, P, Panel, Row, Rows, Tag, Word } from '@/components/ui';

export const siteOf = (url: string) => { const h = url.replace(/^https:\/\/(www\.)?/, '').split('/')[0]; return ({ 'linkedin.com': 'LinkedIn', 'in.linkedin.com': 'LinkedIn', 'github.com': 'GitHub', 'x.com': 'X', 'instagram.com': 'Instagram', 'youtube.com': 'YouTube' } as Record<string, string>)[h] ?? h; };
export const jobOf = (s: Speaker) => [s.designation, s.organisation].filter(Boolean).join(', ');

/** Everything about one person: who they are, what they're doing here, and links an organiser has checked. */
export function About({ s }: { s: Speaker }) {
  return <>
    {!!s.bio && <P>{s.bio}</P>}
    {!!s.part && <Good>{s.part}</Good>}
    {!!s.sessions.length && <Rows>{s.sessions.map((x) => <Row key={x.id} title={x.title} detail={when(x.starts_at)} end={x.status === 'live' ? <Tag is="ok">On now</Tag> : null} />)}</Rows>}
    {!!s.links.length && <Links>{s.links.map((l) => <OutLink key={l} href={l}>{siteOf(l)}</OutLink>)}{s.checked && <Tag is="ok">Organisers checked these links</Tag>}</Links>}
  </>;
}
/** The short list on an event's page. Tap one to read more. */
export const SpeakerRows = ({ list }: { list: Speaker[] }) => <Rows>{list.map((s) => <Row key={s.id} lead={<Portrait photo={s.photo} name={s.name} id={s.id} />} title={s.name} detail={jobOf(s)} end={<Word>{GUESTS[s.kind]}</Word>}><More label={`About ${s.name}`}><About s={s} /></More></Row>)}</Rows>;
/** One big card each, for the page that's all about them. */
export const SpeakerCard = ({ s, children }: { s: Speaker; children?: ReactNode }) => <Panel title={s.name}><Portrait photo={s.photo} name={s.name} id={s.id} big /><Word>{GUESTS[s.kind]}</Word>{!!jobOf(s) && <P>{jobOf(s)}</P>}<About s={s} />{children}</Panel>;
