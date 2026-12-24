'use client';
import { date, plural, rupees, status, when } from '@cleo/shared';
import { useState } from 'react';
import { num } from '../parts/num';
import { Logo, OutLink, PickPhoto } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Form, fromLocal, H2, Links, Meter, More, None, Nums, Oops, Pair, Panel, Row, Rows, Small, Stack, Submit, Switch, Tag, TextBtn, toLocal } from '@/components/ui';
import { api, download, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Pack = { id: number; name: string; amount: number; benefits: string[]; places: number | null; taken: number };
type Promise_ = { id: number; title: string; due_at: string; done_at: string | null; proof: string; late: boolean };
type Deal = { id: number; name: string; contact_id: number; reach: string; status: string; package_id: number | null; package: string | null; amount: number; paid: number; paid_at: string | null; logo: string; placement: string; link: string; show: boolean; notes: string; kept: number; promises: Promise_[] };
type Board = { can_manage: boolean; packages: Pack[]; sponsors: Deal[]; totals: { agreed: number; paid: number; asked: number; promised: number; kept: number }; contacts: { id: number; name: string }[] };

/** From "we could ask them" to money in the bank and every promise kept. */
export default function Sponsors() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Board>(`/events/${id}/sponsors`);
  const [show, setShow] = useState('');
  const d = read.data;
  const late = d?.sponsors.flatMap((s) => s.promises.filter((p) => p.late)).length ?? 0;
  const list = d?.sponsors.filter((s) => !show || (show === 'owing' ? s.status === 'agreed' && s.paid < s.amount : s.status === show)) ?? [];
  return <Screen title={late ? `${plural(late, 'promise')} late` : d?.totals.agreed ? `${rupees(d.totals.agreed)} agreed` : 'Sponsors'} event={event.data} needs={[event, read]}>{d && <>
    <Stack>
      <Panel title="How it stands"><Nums items={[[rupees(d.totals.paid), 'arrived'], [rupees(d.totals.asked), 'asked for'], [`${d.totals.kept}/${d.totals.promised}`, 'promises kept']]} />
        <Meter part={d.totals.paid} of={d.totals.agreed} label={`${rupees(d.totals.paid)} of ${rupees(d.totals.agreed)} arrived`} />
        {d.sponsors.length > 3 && <Field label="Show" value={show} set={setShow} options={[['', 'All'], ['idea', 'To ask'], ['proposed', 'Asked'], ['agreed', 'Agreed'], ['owing', 'Still to pay'], ['declined', 'Said no']]} />}
        {!d.sponsors.length && <None>Nobody yet. Add someone you could ask.</None>}{!!d.sponsors.length && !list.length && <None>None like that.</None>}</Panel>
      {list.map((s) => <One key={s.id} s={s} d={d} id={id} />)}
    </Stack>
    <Stack>
      {d.can_manage && <Add id={id} d={d} />}
      <Panel title="Packages">{d.packages.length ? <Rows>{d.packages.map((p) => <Row key={p.id} title={p.name} detail={p.benefits.join(', ') || 'Nothing promised'} end={<Tag is={p.places && p.taken >= p.places ? 'time' : 'ok'}>{rupees(p.amount)}</Tag>}>
        <Small>{p.places ? `${p.taken} of ${p.places} taken` : `${p.taken} taken`}</Small>{d.can_manage && <More label="Change it"><PackForm id={id} p={p} /></More>}</Row>)}</Rows> : <None>No packages yet. They say what a sponsor gets for their money.</None>}
        {d.can_manage && <More label="Add a package"><PackForm id={id} /></More>}</Panel>
    </Stack></>}</Screen>;
}

function One({ s, d, id }: { s: Deal; d: Board; id: number }) {
  const { act, error, busy } = useAct();
  const [paid, setPaid] = useState('');
  const [is, word] = status('other', s.status);
  const move = (to: string, said: string) => act(() => api.post(`/sponsors/${s.id}/status`, { status: to }), said);
  const owed = s.amount - s.paid;
  return <Panel title={s.name}><Tag is={is}>{word}</Tag>
    {!!s.logo && <Logo photo={s.logo} name={s.name} />}
    <Rows><Row title={rupees(s.amount)} detail={[s.package && `${s.package} package`, s.reach].filter(Boolean).join('. ') || 'No package picked'} end={s.status === 'agreed' ? <Tag is={owed ? 'time' : 'ok'}>{owed ? `${rupees(owed)} to come` : s.paid_at ? `Paid ${date(s.paid_at)}` : 'Paid'}</Tag> : null} />
      {s.promises.map((p) => <Row key={p.id} later={!!p.done_at} title={p.title} detail={p.done_at ? p.proof || 'Done' : `By ${when(p.due_at)}`} end={<Tag is={p.done_at ? 'ok' : p.late ? 'bad' : 'time'}>{p.done_at ? 'Kept' : p.late ? 'Late' : 'To do'}</Tag>}>{!p.done_at && d.can_manage && <Keep id={id} p={p} />}</Row>)}</Rows>
    {!!s.placement && <Small>{`Logo goes on: ${s.placement}`}</Small>}{!!s.link && <OutLink href={s.link}>Their website</OutLink>}{!!s.notes && <Small>{s.notes}</Small>}<Oops>{error}</Oops>
    {d.can_manage && <>
      {s.status !== 'agreed' && <Acts>{s.status !== 'declined' && <Btn small busy={busy} onClick={() => move('declined', 'Noted')}>They said no</Btn>}{s.status !== 'proposed' && <Btn small busy={busy} onClick={() => move('proposed', 'Marked as asked')}>We've asked them</Btn>}{s.status !== 'declined' && <Btn small={s.status === 'idea'} busy={busy} onClick={() => move('agreed', 'Agreed. The budget and the promises are filled in')}>They agreed</Btn>}</Acts>}
      {s.status === 'agreed' && owed > 0 && <More label="Money arrived"><Field label="How much? (₹)" value={paid} set={setPaid} inputMode="numeric" /><Small>Check your club's account first. Cleo only writes it down.</Small><Acts><Btn small busy={busy} disabled={!(num(paid) > 0)} onClick={() => act(() => api.post(`/sponsors/${s.id}/paid`, { amount: num(paid) }), 'Written down').then((r) => r && setPaid(''))}>Write it down</Btn></Acts></More>}
      <More label="Change the details"><Edit s={s} d={d} /></More>
      {s.status === 'agreed' && <More label="Add a promise"><Promised s={s} id={id} /></More>}
      <Links><TextBtn onClick={() => act(() => download('sponsor-proposal', s.id))}>Proposal letter</TextBtn>{s.status === 'agreed' && <TextBtn onClick={() => act(() => download('sponsor-report', s.id))}>Report for them</TextBtn>}{s.status !== 'agreed' && <TextBtn onClick={() => act(() => api.del(`/sponsors/${s.id}`), `${s.name} is off the list`)}>Take them off</TextBtn>}{s.status === 'agreed' && !s.paid && <TextBtn onClick={() => move('declined', 'Noted. Its budget line is gone')}>They backed out</TextBtn>}</Links></>}
  </Panel>;
}

function Keep({ id, p }: { id: number; p: Promise_ }) {
  const [proof, setProof] = useState('');
  const { act, error, busy } = useAct();
  return <More label="We've done it"><Field label="How can they see it?" value={proof} set={setProof} maxLength={300} placeholder="Link to the post, or where it was" /><Oops>{error}</Oops><Acts><Btn small busy={busy} onClick={() => act(() => api.post(`/events/${id}/promises/${p.id}/done`, { proof }), 'Kept')}>Mark it kept</Btn></Acts></More>;
}

function Promised({ s, id }: { s: Deal; id: number }) {
  const [f, setF] = useState({ title: '', due: toLocal(new Date(Date.now() + 864e5)) });
  const { act, error, busy } = useAct();
  return <Form submit={() => { act(() => api.post(`/events/${id}/promises`, { contact_id: s.contact_id, title: f.title, due_at: fromLocal(f.due) }), 'Added').then((r) => r && setF({ ...f, title: '' })); }}>
    <Field label="What did you promise?" value={f.title} set={(title) => setF({ ...f, title })} required maxLength={120} /><Field label="By when?" type="datetime-local" value={f.due} set={(due) => setF({ ...f, due })} required /><Oops>{error}</Oops><Acts><Submit busy={busy}>Add the promise</Submit></Acts></Form>;
}

function Edit({ s, d }: { s: Deal; d: Board }) {
  const [f, setF] = useState({ pack: String(s.package_id ?? ''), amount: String(s.amount), placement: s.placement, link: s.link, show: s.show, notes: s.notes });
  const { act, error, busy } = useAct();
  const fixed = s.status === 'agreed';
  const amount = num(f.amount || '0');
  return <><Acts><PickPhoto busy={busy} pick={(data) => { act(() => api.put(`/sponsors/${s.id}/logo`, { data }), 'Logo added'); }}>{s.logo ? 'Change the logo' : 'Add their logo'}</PickPhoto></Acts>
    <Form submit={() => { act(() => api.patch(`/sponsors/${s.id}`, { ...(fixed ? {} : { package_id: Number(f.pack) || null, amount }), placement: f.placement, link: f.link, show: f.show, notes: f.notes }), 'Saved'); }}>
      {!fixed && <Pair><Field label="Package" value={f.pack} set={(pack) => setF({ ...f, pack, amount: String(d.packages.find((p) => p.id === Number(pack))?.amount ?? f.amount) })} options={[['', 'None'], ...d.packages.map((p): [number, string] => [p.id, p.name])]} /><Field label="Amount (₹)" value={f.amount} set={(x) => setF({ ...f, amount: x })} inputMode="numeric" /></Pair>}
      <Field label="Where does the logo go?" value={f.placement} set={(placement) => setF({ ...f, placement })} maxLength={120} /><Field label="Their website" value={f.link} set={(link) => setF({ ...f, link })} maxLength={300} placeholder="https://" /><Field label="Notes for the team" area value={f.notes} set={(notes) => setF({ ...f, notes })} maxLength={1000} />
      <Switch on={f.show} set={(show) => setF({ ...f, show })} note="Only once they've agreed.">Thank them on the event page</Switch><Oops>{error}</Oops><Acts><Submit busy={busy} disabled={!(amount >= 0)}>Save</Submit></Acts></Form></>;
}

function Add({ id, d }: { id: number; d: Board }) {
  const [f, setF] = useState({ contact: '', name: '', reach: '', pack: '' });
  const { act, error, busy } = useAct();
  const known = d.contacts.filter((c) => !d.sponsors.some((s) => s.contact_id === c.id));
  return <Form panel submit={() => { act((key) => api.post(`/events/${id}/sponsors`, { contact_id: Number(f.contact) || null, name: f.contact ? '' : f.name, reach: f.contact ? '' : f.reach, package_id: Number(f.pack) || null }, key), 'Added').then((r) => r && setF({ contact: '', name: '', reach: '', pack: '' })); }}>
    <H2>Someone to ask</H2>{!!known.length && <Field label="Who?" value={f.contact} set={(contact) => setF({ ...f, contact })} options={[['', 'Someone new'], ...known.map((c): [number, string] => [c.id, c.name])]} />}
    {!f.contact && <Pair><Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={80} /><Field label="How to reach them" value={f.reach} set={(reach) => setF({ ...f, reach })} maxLength={120} /></Pair>}
    <Field label="Which package?" value={f.pack} set={(pack) => setF({ ...f, pack })} options={[['', 'Decide later'], ...d.packages.map((p): [number, string] => [p.id, `${p.name}, ${rupees(p.amount)}`])]} /><Oops>{error}</Oops><Acts><Submit go busy={busy}>Add them</Submit></Acts></Form>;
}

function PackForm({ id, p }: { id: number; p?: Pack }) {
  const start = { name: p?.name ?? '', amount: String(p?.amount ?? ''), places: String(p?.places ?? ''), benefits: p?.benefits.join('\n') ?? '' };
  const [f, setF] = useState(start);
  const { act, error, busy } = useAct();
  const amount = num(f.amount || '0');
  const body = { name: f.name, amount, places: Number(f.places) || null, benefits: f.benefits.split('\n').map((x) => x.trim()).filter(Boolean) };
  return <Form submit={() => { if (p) act(() => api.put(`/packages/${p.id}`, body), 'Saved'); else act((key) => api.post(`/events/${id}/packages`, body, key), `${f.name} is ready`).then((r) => r && setF(start)); }}>
    <Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={40} placeholder="Gold" /><Pair><Field label="Price (₹)" value={f.amount} set={(x) => setF({ ...f, amount: x })} inputMode="numeric" /><Field label="How many can take it?" value={f.places} set={(places) => setF({ ...f, places })} inputMode="numeric" placeholder="Any number" /></Pair>
    <Field label="What they get, one on each line" area value={f.benefits} set={(benefits) => setF({ ...f, benefits })} maxLength={1400} hint="Each one becomes a promise to keep when they agree." /><Oops>{error}</Oops>
    <Acts><Submit busy={busy} disabled={!(amount >= 0)}>{p ? 'Save' : 'Add it'}</Submit></Acts>{p && !p.taken && <TextBtn onClick={() => act(() => api.del(`/packages/${p.id}`), 'Package removed')}>Remove it</TextBtn>}</Form>;
}
