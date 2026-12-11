-- Part 17B (ADR 0053): the status of an account its customer erased. On
-- its own: PostgreSQL uses a new enum value only once the transaction that
-- added it has ended, and the next migration's rules name it.
ALTER TYPE "UserStatus" ADD VALUE 'ERASED';
