import { z } from 'zod';
import { ReturnReason } from '../generated/prisma/enums';
import { MAX_NOTE_LENGTH, MAX_RETURN_PHOTOS } from './return-rules';

const NOTE = `Say what is wrong, in at most ${MAX_NOTE_LENGTH} characters`;
const PHOTOS = `Add 1 to ${MAX_RETURN_PHOTOS} photos of what is wrong`;

// A line of a return: a pack size of the order, by its SKU, as the
// customer sees it, and how many of its packs come back.
const returnLineSchema = z.object({
  sku: z.string().trim().min(1, 'Name the line by its SKU').max(64),
  packs: z
    .number()
    .int('Return whole packs')
    .min(1, 'Return at least 1 pack')
    .max(100, 'Return at most 100 packs of a line'),
});

// Asking to send packs of a delivered order back (part 16A, ADR 0050):
// which packs, why, what is wrong in the customer's words, and the photos
// uploaded for it, in the order they are shown.
export const askReturnSchema = z.object({
  reason: z.enum(ReturnReason, 'Choose why: DAMAGED, WRONG_ITEM or EXPIRED'),
  note: z.string(NOTE).trim().min(1, NOTE).max(MAX_NOTE_LENGTH, NOTE),
  lines: z
    .array(returnLineSchema, 'Choose the packs to return')
    .min(1, 'Choose at least 1 pack to return')
    .max(50, 'An order has at most 50 lines')
    .refine(
      (lines) => new Set(lines.map((line) => line.sku)).size === lines.length,
      'Name each line once',
    ),
  photoIds: z
    .array(z.uuid('Send the IDs the photo uploads answered'), PHOTOS)
    .min(1, PHOTOS)
    .max(MAX_RETURN_PHOTOS, PHOTOS)
    .refine((ids) => new Set(ids).size === ids.length, 'Send each photo once'),
});
export type AskReturnInput = z.infer<typeof askReturnSchema>;
