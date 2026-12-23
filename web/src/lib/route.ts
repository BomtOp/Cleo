import { useParams } from 'next/navigation';

/** The number in the address. A missing or odd one becomes 0, which the backend answers with "can't find that". */
export const useId = (name = 'id') => Number(useParams<Record<string, string>>()[name]) || 0;
