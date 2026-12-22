import { z } from 'zod';

// A customer's notifications, the newest first (part 18B, ADR 0055).
export const myNotificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type MyNotificationsQuery = z.infer<typeof myNotificationsQuerySchema>;

// Seen up to the newest one the customer was shown; with nothing said, up
// to now. A later time than now counts as now.
export const notificationsSeenSchema = z
  .object({
    upTo: z.iso
      .datetime('Give the time of the newest notification shown')
      .optional(),
  })
  .optional();
export type NotificationsSeenInput = z.infer<typeof notificationsSeenSchema>;
