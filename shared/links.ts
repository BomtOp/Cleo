/** Where an event's menu goes, in one place for both apps. */
type Ev = { id: number; my_role?: string };
type Links = [string, string][];
const runs = (role = '') => ['lead', 'organiser'].includes(role);

/** Grouped by when you'd want them. Things a person can't open are left out. */
export function eventMenu({ id, my_role }: Ev): [string, Links][] {
  const to = (name: string, page: string): [string, string] => [name, `/events/${id}${page && `/${page}`}`];
  const manage = runs(my_role);
  const office = manage || my_role === 'faculty';
  return [
    ['On the day', [to('The quad', ''), to('Crew chat', 'chat'), ...(manage ? [to('Tell everyone', 'alerts')] : []), to('Live Q&A and polls', 'qa'), to('Problems', 'incidents'), ...(my_role !== 'faculty' ? [to('Door check-in', 'door')] : []), to('Map and crowds', 'map')]],
    ['Your guests', [to('What guests see', 'page'), to('Suggestion box', 'ideas'), to('Their questions', manage ? 'questions' : 'ask'), to('Guests and speakers', 'speakers'), to('Reviews', 'reviews'), to('Photo album', 'album'), to('Help and complaints', 'help')]],
    ['Getting ready', [to('Plan', 'plan'), to('Programme', 'schedule'), to('Permissions', 'permissions'), ...(office ? [to('Team and approval', 'team'), to('Risks', 'risks'), to('Tickets and payments', 'payments'), to('Money', 'money')] : [])]],
  ];
}
/** What's yours, whatever you do here. */
export const myLinks = (student: boolean): Links => [
  ['My shifts and profile', '/me'], ['My avatar', '/me/avatar'], ['My tickets', '/me/tickets'], ['My payments', '/me/payments'], ['All events', '/events'], ['All clubs', '/clubs'], [student ? 'Asked of me' : 'Approvals', '/approvals'],
];
/** The sections a guest moves between. */
export const guestTabs = (id: number): Links => [['The event', `/events/${id}`], ['Ask Cleo', `/events/${id}/ask`], ['Live Q&A', `/events/${id}/qa`], ['Ideas', `/events/${id}/ideas`], ['Album', `/events/${id}/album`], ['Squads', `/events/${id}/squads`], ['Help', `/events/${id}/help`]];
