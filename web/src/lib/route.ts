import { useParams, useRouter, useSearchParams } from 'next/navigation';

/** A piece of the address, such as the code in /passport/2/abc. */
export const useParam = (name: string) => useParams<Record<string, string>>()[name] ?? '';
/** The number in the address. A missing or odd one becomes 0, which the backend answers with "can't find that". */
export const useId = (name = 'id') => Number(useParam(name)) || 0;
export const useQuery = (name: string) => useSearchParams().get(name);
export const useGo = useRouter;
