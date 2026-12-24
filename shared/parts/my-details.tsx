'use client';
import { useState } from 'react';
import { PickPhoto } from '@/components/fun';
import { Acts, Btn, Face, Field, Oops, Pair, Panel, Row, Rows, Small, TextLink } from '@/components/ui';
import { api, useAct, useApi, useMe } from '@/lib/data';

type Details = { roll_no: string; department: string; study_year: string; phone: string; photo: string; email: string };
const YEARS = ['', 'First year', 'Second year', 'Third year', 'Fourth year', 'Fifth year', 'Postgraduate', 'Staff'];

/** What a committee needs to know about you, and who gets to see it. */
export function MyDetails() {
  const { data } = useApi<Details>('/me/details');
  return data ? <Form key={data.photo} d={data} /> : null;
}
function Form({ d }: { d: Details }) {
  const me = useMe();
  const [f, setF] = useState({ roll_no: d.roll_no, department: d.department, study_year: d.study_year, phone: d.phone });
  const { act, error, busy } = useAct();
  return <Panel title="Your details">
    <Rows><Row lead={<Face id={me.data?.id ?? 0} photo={d.photo} />} title={me.data?.name} detail={d.email} end={<TextLink href={`/people/${me.data?.id}`}>See your profile</TextLink>} /></Rows>
    <Acts><PickPhoto busy={busy} pick={(data) => act(() => api.put('/me/photo', { data }), 'Looking good')}>{d.photo ? 'Change photo' : 'Add a photo'}</PickPhoto>{!!d.photo && <Btn small busy={busy} onClick={() => act(() => api.put('/me/photo', { data: null }), 'Photo removed')}>Remove</Btn>}</Acts>
    <Pair><Field label="Roll number" value={f.roll_no} set={(roll_no) => setF({ ...f, roll_no })} maxLength={30} /><Field label="Year" value={f.study_year} set={(study_year) => setF({ ...f, study_year })} options={YEARS.map((y) => [y, y || 'Not set'])} /></Pair>
    <Pair><Field label="Branch" value={f.department} set={(department) => setF({ ...f, department })} maxLength={60} /><Field label="Phone" value={f.phone} set={(phone) => setF({ ...f, phone })} maxLength={20} autoComplete="tel" placeholder="+91" /></Pair>
    <Small>Everyone signed in sees your photo, branch and year. Only people organising you, and the campus office, see your roll number, email and phone.</Small>
    <Oops>{error}</Oops><Acts><Btn busy={busy} onClick={() => act(() => api.put('/me/details', f), 'Saved')}>Save details</Btn></Acts></Panel>;
}
