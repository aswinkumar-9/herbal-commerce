import { z } from 'zod';

// Deleting one's own account (part 17B, ADR 0053) asks for the password.
// Like signing in, only its length is checked here: the rules for choosing
// one may change, and older passwords must keep working.
export const eraseAccountSchema = z.object({
  password: z
    .string()
    .min(1, 'Password is required')
    .max(128, 'Password must be at most 128 characters'),
});
export type EraseAccountInput = z.infer<typeof eraseAccountSchema>;
