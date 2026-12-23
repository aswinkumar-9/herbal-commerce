# The shop's backup tool (part 20, ADR 0057): pg_dump and pg_restore from
# the database's own image, so their version is the database's, and age to
# encrypt. Alpine 3.25's age 1.4.0-r0 was built on 2026-12-02.
FROM postgres:17.12-alpine3.25@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325
RUN apk add --no-cache age=1.4.0-r0
COPY --chmod=755 herbal-backup.sh /usr/local/bin/herbal-backup
# The API's user, so the photos put back stay its own.
USER 1000:1000
ENTRYPOINT ["herbal-backup"]
