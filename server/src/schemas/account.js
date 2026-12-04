import { z } from 'zod';

export const updateSettingsBody = z.object({
  followUpDays: z.coerce
    .number()
    .int('Must be a whole number of days')
    .min(1, 'At least 1 day')
    .max(365, 'At most 365 days'),
});

/** Deleting an account needs an explicit confirmation word, so a stray request can't do it. */
export const deleteAccountBody = z.object({
  confirm: z.literal('DELETE', { error: 'Type DELETE to confirm' }),
});
