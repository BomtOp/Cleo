/** Where an event's menu goes, in one place for both apps. */
type Ev = { id: number; my_role?: string };
const runs = (role = '') => ['lead', 'organiser'].includes(role);

export function eventLinks({ id, my_role }: Ev): [string, string][] {
  const base = `/events/${id}`;
  return [
    ['The quad', base], ['Crew chat', `${base}/chat`], ...(runs(my_role) ? [['Tell everyone', `${base}/alerts`]] as [string, string][] : []),
    ['Programme', `${base}/schedule`], ['Plan', `${base}/plan`], ['Help and complaints', `${base}/help`], ['Photo album', `${base}/album`], ['What guests see', `${base}/page`],
    ['Map and crowds', `${base}/map`], ['Problems', `${base}/incidents`], ...(my_role !== 'faculty' ? [['Door check-in', `${base}/door`]] as [string, string][] : []),
    ...(runs(my_role) || my_role === 'faculty' ? [['Money', `${base}/money`], ['Risks', `${base}/risks`], ['Team and approval', `${base}/team`]] as [string, string][] : []),
  ];
}
/** The sections a guest moves between. */
export const guestTabs = (id: number): [string, string][] => [['The event', `/events/${id}`], ['Album', `/events/${id}/album`], ['Squads', `/events/${id}/squads`], ['Help', `/events/${id}/help`]];
