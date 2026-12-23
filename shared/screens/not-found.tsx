'use client';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Panel } from '@/components/ui';

export default function NotFound() {
  return <Screen title="Can't find that"><Panel><Big>That page doesn't exist, or the link was cut short.</Big><Acts><Btn go href="/">Take me home</Btn></Acts></Panel></Screen>;
}
