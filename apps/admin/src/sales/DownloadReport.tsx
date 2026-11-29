import {
  ChevronDown,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { problemMessage } from '../api/problems';
import { saveFile } from '../api/save-file';
import { Button } from '../components/Button';
import { useToasts } from '../components/toast-context';
import { DURATION, EASE_OUT } from '../motion';
import { downloadReport } from './sales-api';
import type { FileFormat, ReportName } from './sales-api';
import type { SalesFilter } from './sales-filters';
import type { Period, Unit } from './sales-periods';

interface Choice {
  format: FileFormat;
  label: string;
  note: string;
  icon: LucideIcon;
}

const pdf = (note: string): Choice => ({
  format: 'pdf',
  label: 'PDF',
  note,
  icon: FileText,
});
const csv = (note: string): Choice => ({
  format: 'csv',
  label: 'CSV files',
  note,
  icon: FileArchive,
});

const TAB_PDF = 'Laid out like this tab, then every table in full.';
const TAB_CSV = 'Every table in a zip, for other programs.';
const UNNAMED = ' Never names a customer.';

// What each report comes as (part 15F): a PDF laid out like the page, to
// print or pass on; the sales report also as an Excel file; and CSV files
// for other programs.
export const CHOICES: Record<ReportName, Choice[]> = {
  sales: [
    pdf('Laid out like the page, then every table in full.'),
    {
      format: 'xlsx',
      label: 'Excel',
      note: 'Every table and the sales register, with charts.',
      icon: FileSpreadsheet,
    },
    csv('Every table and the sales register in a zip.'),
  ],
  customers: [pdf(`${TAB_PDF}${UNNAMED}`), csv(`${TAB_CSV}${UNNAMED}`)],
  orders: [pdf(TAB_PDF), csv(TAB_CSV)],
  stock: [pdf(TAB_PDF), csv(TAB_CSV)],
};

const PREPARING: Record<FileFormat, string> = {
  pdf: 'Preparing the PDF…',
  xlsx: 'Preparing the Excel file…',
  csv: 'Preparing the CSV files…',
};

// The report shown, as a file (part 15D, ADR 0047; part 15F): the same
// period, filters and chart bars. A button opens the files it comes as;
// choosing one downloads it. The API writes each download to the audit
// log.
export function DownloadReport({
  report,
  period,
  filter,
  unit,
}: {
  report: ReportName;
  period: Period;
  filter: SalesFilter;
  unit?: Unit | undefined;
}) {
  const toasts = useToasts();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<FileFormat | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  // The choices go away on Escape, on a click anywhere else, and when the
  // keyboard moves on past them (some browsers move no focus on a click).
  useEffect(() => {
    const box = root.current;
    if (!open || !box) {
      return;
    }
    function away(event: PointerEvent) {
      if (!box?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        button.current?.focus();
      }
    }
    function left(event: FocusEvent) {
      const next = event.relatedTarget as Node | null;
      if (next && !box?.contains(next)) {
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    box.addEventListener('focusout', left);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape);
      box.removeEventListener('focusout', left);
    };
  }, [open]);

  async function download(format: FileFormat) {
    close();
    setBusy(format);
    setProblem(null);
    try {
      const { file, fileName } = await downloadReport(
        report,
        format,
        period,
        filter,
        unit,
      );
      saveFile(file, fileName);
      toasts.show(`Downloaded ${fileName}`);
    } catch (error) {
      setProblem(problemMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div ref={root} className="flex flex-col items-start gap-2 sm:items-end">
      <div className="relative">
        <Button
          ref={button}
          icon={Download}
          busy={busy !== null}
          busyLabel={busy ? PREPARING[busy] : undefined}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((now) => !now)}
        >
          Download
          <ChevronDown
            aria-hidden="true"
            className={`size-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          />
        </Button>
        <AnimatePresence>
          {open ? (
            <motion.fieldset
              key="choices"
              id={id}
              initial={{ opacity: 0, y: -4 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: DURATION.fast, ease: EASE_OUT },
              }}
              exit={{
                opacity: 0,
                y: -4,
                transition: { duration: DURATION.fast, ease: EASE_OUT },
              }}
              className="glass absolute top-full left-0 z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-card border border-line/70 p-2 shadow-clay inset-shadow-glass sm:right-0 sm:left-auto"
            >
              {/* Floated, so it sits inside the box, not on its edge. */}
              <legend className="float-left w-full px-3 pt-1 pb-2 text-xs font-medium text-ink-muted">
                The {report} report as
              </legend>
              <ul className="clear-left space-y-1">
                {CHOICES[report].map((choice) => (
                  <li key={choice.format}>
                    <button
                      type="button"
                      aria-labelledby={`${id}-${choice.format}`}
                      aria-describedby={`${id}-${choice.format}-note`}
                      onClick={() => void download(choice.format)}
                      className="flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      <choice.icon
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-ink-muted"
                      />
                      <span>
                        <span
                          id={`${id}-${choice.format}`}
                          className="block text-sm font-medium"
                        >
                          {choice.label}
                        </span>
                        <span
                          id={`${id}-${choice.format}-note`}
                          className="block text-xs text-ink-muted"
                        >
                          {choice.note}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </motion.fieldset>
          ) : null}
        </AnimatePresence>
      </div>
      {problem ? (
        <p role="alert" className="max-w-xs text-sm text-danger sm:text-right">
          The file could not be made. {problem}
        </p>
      ) : null}
    </div>
  );
}
