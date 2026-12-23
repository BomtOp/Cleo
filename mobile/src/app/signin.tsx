import SignIn from '@cleo/shared/screens/sign-in';
import { useState } from 'react';
import { Acts, Btn, Field, More, Panel, Small } from '@/components/ui';
import { setSite, site } from '@/lib/data';

/** Sign-in is shared too. Only the phone app has to be told where Cleo is running. */
export default function PhoneSignIn() {
  const [url, setUrl] = useState(site());
  return <SignIn extra={<Panel><More label="Where is Cleo running?"><Field label="Website address" value={url} set={setUrl} autoComplete="off" /><Small>Your college's Cleo website. The app and the website share everything.</Small><Acts><Btn disabled={!/^https?:\/\/\S+/.test(url.trim())} onClick={() => setSite(url)}>Use this one</Btn></Acts></More></Panel>} />;
}
