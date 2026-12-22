// Writes the admin console's security headers as Caddy configuration, for
// the console's image (part 20, ADR 0057). They come from the same code as
// those of `pnpm admin:preview` (src/security-headers.ts), so the two can't
// drift apart.
//   node scripts/caddy-headers.mjs <the API's MEDIA_BASE_URL> > headers.caddy
import { securityHeaders } from '../src/security-headers.ts';

const mediaBaseUrl = process.argv[2];
if (!mediaBaseUrl) {
  console.error("Give the API's MEDIA_BASE_URL, where the shop's images are.");
  process.exit(1);
}

const lines = Object.entries(securityHeaders(mediaBaseUrl)).map(
  ([name, value]) => {
    // Nothing that could end the quoted value or start a Caddy placeholder.
    if (!/^[A-Za-z-]+$/.test(name) || /["\\{}\r\n]/.test(value)) {
      throw new Error(`The ${name} header can't be written safely`);
    }
    return `\t${name} "${value}"`;
  },
);
// Caddy names itself in a Server header unless told not to.
process.stdout.write(`header {\n${lines.join('\n')}\n\t-Server\n}\n`);
