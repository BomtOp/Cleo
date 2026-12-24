import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { clubSections, eventSections, mySections, type Section, TABS, wayfind } from './links.ts';

const ROLES = ['lead', 'organiser', 'faculty', 'crew', 'guest'];
const fest = (my_role: string) => ({ id: 7, name: 'Fest', my_role });
const all = (list: Section[]) => list.flatMap((s) => s.pages.map(([name, href]) => ({ section: s.name, name, href })));
const sets = [...ROLES.map((r) => eventSections(fest(r))), eventSections({ ...fest('crew'), runs: ['photos', 'guests', 'sponsors', 'money', 'kit'] }), clubSections({ id: 7, name: 'Club', my_role: 'president' }), mySections(true), mySections(false)];

test('every link has a page in the website and the phone app', () => {
  for (const { href } of [...sets.flatMap(all), ...TABS.map(([, , href]) => ({ href }))]) {
    const page = href.replace('/7', '/[id]');
    assert.ok(existsSync(new URL(`../web/src/app${page}/page.tsx`, import.meta.url)), `website ${page}`);
    assert.ok([`${page}.tsx`, `${page}/index.tsx`].some((f) => existsSync(new URL(`../mobile/src/app${f}`, import.meta.url))), `phone ${page}`);
  }
});

test('a page belongs to one section, and few enough to read at a glance', () => {
  for (const list of sets) {
    const pages = all(list).map((p) => p.href);
    assert.equal(new Set(pages).size, pages.length);
    assert.ok(list.length <= 7 && list.every((s) => s.pages.length <= 6));
  }
});

test('every page knows its section, its name and the way back', () => {
  for (const role of ROLES) for (const { section, name, href } of all(eventSections(fest(role)))) {
    const way = wayfind(href, { event: fest(role) });
    assert.equal(way.tab, '/events');
    assert.equal(way.section?.name, section);
    assert.equal(way.page, href === '/events/7' ? undefined : name);
    assert.deepEqual(way.crumbs, [['Events', '/events'], ['Fest', '/events/7']]);
  }
});

test('a single problem sits under Problems and keeps its own headline', () => {
  const way = wayfind('/events/7/incidents/3', { event: fest('lead') });
  assert.equal(way.section?.name, 'Live');
  assert.equal(way.page, undefined);
});

test('pages outside a section still say how to get back', () => {
  assert.deepEqual(wayfind('/events/new').crumbs, [['Events', '/events']]);
  assert.deepEqual(wayfind('/n/6').crumbs, [['Home', '/campus']]);
  assert.equal(wayfind('/me/payments/4').section?.name, 'Payments');
  assert.equal(wayfind('/approvals').tab, '/me');
});
