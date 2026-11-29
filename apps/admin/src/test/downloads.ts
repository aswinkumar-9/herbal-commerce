import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { vi } from 'vitest';
import { XLSX_TYPE } from '../sales/sales-api';

// The reports' downloads in the tests (part 15D; part 15F): the API's
// answers, and what the page handed the browser to save.

export const EXPORT = (report: string, search: string) =>
  `GET /v1/staff/reports/${report}/export?${search}`;

export const FILE_TYPES = {
  pdf: 'application/pdf',
  xlsx: XLSX_TYPE,
  csv: 'application/zip',
} as const;

// The API's answer: a file of its type, by its name.
export const fileOf = (type: string, name: string) => () =>
  new Response('file', {
    status: 200,
    headers: {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${name}"`,
    },
  });

// What the page handed the browser to save: the link clicked, its file.
export function savedFiles() {
  const saved: { name: string; url: string }[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:report');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
    function click(this: HTMLAnchorElement) {
      saved.push({ name: this.download, url: this.href });
    },
  );
  return saved;
}

// Opens the page's download choices and picks one: PDF, Excel or CSV
// files.
export async function downloadAs(user: UserEvent, choice: string) {
  await user.click(screen.getByRole('button', { name: 'Download' }));
  await user.click(await screen.findByRole('button', { name: choice }));
}
