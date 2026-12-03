import { z } from 'zod';
import { ReturnStatus } from '../generated/prisma/enums';
import { MAX_NOTE_LENGTH } from './return-rules';

// A page of returns for staff (part 16B, ADR 0051): those in one status,
// such as REQUESTED for the ones to decide, the oldest first, as the work
// comes, or the newest first. Pages continue after the ID of the last
// return shown. Query values arrive as text.
export const staffReturnListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.uuid().optional(),
  status: z
    .enum(ReturnStatus, 'Use a return status, such as REQUESTED')
    .optional(),
  sort: z.enum(['newest', 'oldest'], 'Use newest or oldest').default('oldest'),
});
export type StaffReturnListQuery = z.infer<typeof staffReturnListQuerySchema>;

const WHY = `Say why, in at most ${MAX_NOTE_LENGTH} characters: the customer reads it`;

// Refusing a return: why, for the customer to read.
export const refuseReturnSchema = z.object({
  reason: z.string(WHY).trim().min(1, WHY).max(MAX_NOTE_LENGTH, WHY),
});
export type RefuseReturnInput = z.infer<typeof refuseReturnSchema>;

const NOTE = `Write the note in at most ${MAX_NOTE_LENGTH} characters: the customer reads it`;

// Packs of a line put back on sale, into a batch the order took them from.
const backOnSaleSchema = z.object({
  batchNumber: z.string().trim().min(1, 'Name the batch').max(64),
  packs: z
    .number()
    .int('Put whole packs back')
    .min(1, 'Put at least 1 pack back'),
});

// What arrived of one line of the return, by its SKU, and which of those
// packs go back on sale: sealed, with 6 months or more left.
const arrivedLineSchema = z.object({
  sku: z.string().trim().min(1, 'Name the line by its SKU').max(64),
  arrivedPacks: z
    .number()
    .int('Count whole packs')
    .min(0, 'Count 0 or more packs'),
  backOnSale: z
    .array(backOnSaleSchema)
    .max(20)
    .default([])
    .refine(
      (batches) =>
        new Set(batches.map((batch) => batch.batchNumber)).size ===
        batches.length,
      'Name each batch once',
    ),
});

// Checking a return's packs when they arrive: every line of the return,
// once, and a note for the customer if anything is not as asked.
export const receiveReturnSchema = z.object({
  lines: z
    .array(arrivedLineSchema, 'Count what arrived of each line')
    .min(1, 'Count what arrived of each line')
    .max(50)
    .refine(
      (lines) => new Set(lines.map((line) => line.sku)).size === lines.length,
      'Name each line once',
    ),
  note: z
    .string(NOTE)
    .trim()
    .min(1, NOTE)
    .max(MAX_NOTE_LENGTH, NOTE)
    .optional(),
});
export type ReceiveReturnInput = z.infer<typeof receiveReturnSchema>;
