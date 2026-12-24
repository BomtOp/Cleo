/**
 * Where everything lives, in one place for both apps.
 * The five places in TABS never change. Inside an event, a club or your own things, the sections sit at the top of
 * every page, in the order the work happens, and a section with several pages lists them underneath.
 */
export type Links = [string, string][];
export type Section = { name: string; pages: Links };
export type Spot = { id: number; name: string; my_role?: string | null; /** Parts of an event this person looks after. */ runs?: string[] };

export const TABS = [['Home', 'home', '/campus'], ['Events', 'events', '/events'], ['Clubs', 'clubs', '/clubs'], ['Inbox', 'inbox', '/inbox'], ['Me', 'me', '/me']] as const;

/** Things a person can't open are left out. */
export function eventSections({ id, my_role, runs = [] }: Spot): Section[] {
  const to = (name: string, page = ''): [string, string] => [name, `/events/${id}${page && `/${page}`}`];
  const lead = ['lead', 'organiser'].includes(my_role ?? '');
  const faculty = my_role === 'faculty';
  if (!my_role || my_role === 'guest') return [
    { name: 'Event', pages: [to('Event')] },
    { name: 'Questions', pages: [to('Ask Cleo', 'ask'), to('Live Q&A', 'qa')] },
    { name: 'Join in', pages: [to('Ideas', 'ideas'), to('Squads', 'squads'), to('Photos', 'album'), to('Memory wall', 'wall'), to('Reviews', 'reviews'), to('Recap', 'recap')] },
    { name: 'Help', pages: [to('Help', 'help')] },
  ];
  const office = lead || faculty;
  const may = (area: string) => lead || runs.includes(area);
  return [
    { name: 'Overview', pages: [to('Overview'), ...(office ? [to('Dashboard', 'desk')] : []), ...(lead ? [to('Mission control', 'mission')] : [])] },
    { name: 'Plan', pages: [to('Tasks', 'plan'), to('Programme', 'schedule'), to('Calendar', 'calendar'), to('Rooms and kit', 'resources'), to('Permissions', 'permissions'), ...(office ? [to('Risks', 'risks')] : [])] },
    { name: 'Crew', pages: [to('Shifts', 'crew'), to('Committee', 'committee'), to('Chat', 'chat'), to('Radio', 'radio'), ...(office ? [to('Team and approval', 'team')] : [])] },
    { name: 'Live', pages: [to('Problems', 'incidents'), to('Report a problem', 'report'), ...(lead ? [to('Announce', 'alerts')] : []), ...(faculty ? [] : [to('Check-in', 'door')]), to('Live Q&A', 'qa'), to('Map', 'map')] },
    { name: 'Guests', pages: [to('Event page', 'page'), to('Speakers', 'speakers'), ...(may('guests') ? [to('Hospitality', 'hospitality')] : []), lead ? to('Questions', 'questions') : to('Ask Cleo', 'ask'), to('Ideas', 'ideas'), to('Help desk', 'help')] },
    { name: 'Money', pages: [...(office || may('money') ? [to('Budget', 'money')] : []), to('Bills', 'expenses'), ...(office || may('sponsors') ? [to('Sponsors', 'sponsors')] : []), ...(office ? [to('Sales', 'payments')] : [])] },
    { name: 'After', pages: [...(office ? [to('Final report', 'final-report')] : []), to('History', 'notes'), to('Photos', 'album'), to('Memory wall', 'wall'), ...(office ? [to('Certificates', 'certificates')] : []), to('Reviews', 'reviews')] },
  ];
}
export function clubSections({ id, my_role }: Spot): Section[] {
  if (!my_role) return [];
  const to = (name: string, page = ''): [string, string] => [name, `/clubs/${id}${page && `/${page}`}`];
  const lead = my_role !== 'member';
  return [
    { name: 'About', pages: [to('About')] },
    { name: 'Tasks', pages: [to('Tasks', 'board'), to('Calendar', 'calendar')] },
    { name: 'Kit', pages: [to('Equipment', 'assets'), to('Supplies', 'stock')] },
    { name: 'People', pages: [to('Committee', 'committee'), ...(lead ? [to('Recruitment', 'recruitment'), to('Other clubs', 'network')] : [])] },
    { name: 'Records', pages: [to('Past events', 'memory'), to('Handover', 'handover')] },
  ];
}
export function mySections(student = true): Section[] {
  const asked: Section = { name: student ? 'Requests' : 'Approvals', pages: [[student ? 'Requests' : 'Approvals', '/approvals']] };
  const shifts: Section = { name: 'Shifts', pages: [['Shifts', '/me']] };
  return [
    ...(student ? [shifts] : [asked, shifts]),
    { name: 'Tickets', pages: [['Tickets', '/me/tickets']] }, { name: 'Payments', pages: [['Payments', '/me/payments']] },
    ...(student ? [asked] : []),
    { name: 'Profile', pages: [['Profile', '/me/profile'], ['Avatar', '/me/avatar'], ['My record', '/me/passport']] },
  ];
}

export type Way = {
  /** Which of the five is lit. */
  tab: string;
  /** The way back up, nearest last. */
  crumbs: Links;
  sections: Section[]; section?: Section;
  /** The page they're on, if it's in a section. */
  page?: string;
  /** The first page of an event or club, whose headline is its own. */
  front: boolean;
};
const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** Where this page is, and how to get out of it. */
export function wayfind(path: string, { event, club, student }: { event?: Spot; club?: Spot; student?: boolean } = {}): Way {
  const tab = event || under(path, '/events') || path === '/calendar' ? '/events' : club || under(path, '/clubs') || under(path, '/kit') ? '/clubs' : path === '/inbox' ? '/inbox' : under(path, '/me') || path === '/approvals' ? '/me' : '/campus';
  const mine = tab === '/me';
  const sections = event ? eventSections(event) : club ? clubSections(club) : mine ? mySections(student) : [];
  // The longest address that this page is under wins, so a single problem belongs to Problems.
  let best: { section: Section; name: string; href: string } | undefined;
  for (const section of sections) for (const [name, href] of section.pages) if (under(path, href) && href.length > (best?.href.length ?? 0)) best = { section, name, href };
  const root = event ? `/events/${event.id}` : club ? `/clubs/${club.id}` : '';
  const front = !!root && path === root;
  const exact = best && (best.href === path || mine) && !front;
  if (best && root && best.href === root && !front) best = undefined; // a page that isn't in any section
  const crumbs: Links = event ? [['Events', '/events'], [event.name, root]] : club ? [['Clubs', '/clubs'], [club.name, root]]
    : TABS.some(([, , h]) => h === path) || mine ? [] : [[TABS.find(([, , h]) => h === tab)![0], tab]];
  return { tab, crumbs, sections, section: best?.section, page: exact ? best?.name : path === '/calendar' ? 'Calendar' : TABS.find(([, , h]) => h === path && h !== '/campus')?.[0], front };
}
