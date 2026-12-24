/** "1,20,000" or "₹450" as a number. Not a number when it isn't one. */
export const num = (s: string) => Math.round(Number(s.replace(/[,₹\s]/g, '') || NaN));
