import z from '@deepseek-ai/schemastery';

/** Host half of the status-lamp bundle; the Client module owns every row decoration. */
export const Config = z.object({
  filterMode: z.union(['multi', 'combo']).default('combo').volatile(),
});

export function apply() {}
