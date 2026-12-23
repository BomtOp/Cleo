'use client';
import dynamic from 'next/dynamic';
export type { Glow } from './plan-graph';
/** The graph library is large and only needed on one tab, so it loads when that tab opens. */
export const PlanGraph = dynamic(() => import('./plan-graph'), { ssr: false, loading: () => <div className="graph" /> });
