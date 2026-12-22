-- The running API's rights in its database (part 20, ADR 0057). Applied by
-- the migrate service after every migration, as the tables' owner, so the
-- tables a migration adds are covered too. The API reads and writes rows,
-- but never changes a table, and never touches Prisma's record of
-- migrations.
GRANT USAGE ON SCHEMA public TO herbal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO herbal_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO herbal_app;

-- Audit entries are only ever added and read (ADR 0017); its triggers
-- refuse the rest as well.
REVOKE UPDATE, DELETE ON "audit_log" FROM herbal_app;

REVOKE ALL ON "_prisma_migrations" FROM herbal_app;
