import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuditContext } from '../audit/audit-context';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersReportService } from './customers-report.service';
import { OrdersReportService } from './orders-report.service';
import { CSV_READING, csvZip, ZIP_TYPE } from './report-csv';
import { PDF_TYPE } from './report-pdf';
import {
  type About,
  isNarrowed,
  momentName,
  narrowedName,
  periodName,
  reportFileName,
} from './report-tables';
import type {
  SalesExportQuery,
  SalesFormat,
  TabExportQuery,
  TabFormat,
} from './reports.schemas';
import { salesPdf } from './sales-pdf';
import type { Period, SalesFilters } from './sales-report.service';
import { MAX_REGISTER_LINES, SalesReportService } from './sales-report.service';
import { figuresOf, salesTables, summaryTable } from './sales-tables';
import { salesWorkbook, XLSX_TYPE } from './sales-workbook';
import { StockReportService } from './stock-report.service';
import { customersPdf, ordersPdf, stockPdf } from './tab-pdf';
import { customersTables, ordersTables, stockTables } from './tab-tables';

export const TOO_MANY_LINES = `More than ${MAX_REGISTER_LINES.toLocaleString('en-IN')} lines were sold or refunded in this period: download a shorter one`;

export interface ExportFile {
  fileName: string;
  type: string;
  file: Buffer;
}

// The sales report's files: what each is called, and its type.
const SALES_FILES: Record<
  SalesFormat,
  { extension: 'xlsx' | 'zip' | 'pdf'; type: string }
> = {
  xlsx: { extension: 'xlsx', type: XLSX_TYPE },
  csv: { extension: 'zip', type: ZIP_TYPE },
  pdf: { extension: 'pdf', type: PDF_TYPE },
};

// The other reports' files.
const TAB_FILES: Record<TabFormat, { extension: 'zip' | 'pdf'; type: string }> =
  {
    csv: { extension: 'zip', type: ZIP_TYPE },
    pdf: { extension: 'pdf', type: PDF_TYPE },
  };

// The zip's note: what the download is, then how its files read.
function aboutLines(about: About): string[] {
  return [
    `${about.title} · Herbal Commerce`,
    '',
    `Period: ${about.period}`,
    ...(about.comparedWith ? [`Compared with: ${about.comparedWith}`] : []),
    `Narrowed to: ${narrowedName(about.filters)}`,
    `${about.asOf.label}: ${about.asOf.value}`,
    `Prepared: ${momentName(about.preparedAt)} India time, by ${about.preparedBy}`,
    '',
    ...about.notes,
    '',
    ...CSV_READING,
  ];
}

const figuresAsOf = (refreshedAt: Date | null) => ({
  label: 'Figures as of',
  value: refreshedAt
    ? `${momentName(refreshedAt)} India time`
    : 'not yet worked out',
});
const readLive = (readAt: Date) => ({
  label: 'Read live',
  value: `${momentName(readAt)} India time`,
});

// The reports as files, for Super Users (part 15D, ADR 0047; part 15F):
// the sales report as an Excel workbook, as CSV files or as a PDF, and the
// customers, orders and stock reports as CSV files or as a PDF. Each
// download is
// written to the audit log: a file can be passed on, so who took a copy,
// of what, is kept. No file names a customer.
@Injectable()
export class ReportExportsService {
  constructor(
    private readonly reports: SalesReportService,
    private readonly customersReport: CustomersReportService,
    private readonly ordersReport: OrdersReportService,
    private readonly stockReport: StockReportService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async sales(
    query: SalesExportQuery,
    context: AuditContext,
    now: Date = new Date(),
  ): Promise<ExportFile> {
    const data = await this.reports.forExport(query);
    if (!data) {
      throw new BadRequestException(TOO_MANY_LINES);
    }
    const preparedBy = await this.preparedBy(context);
    const { report } = data;
    const narrowed = isNarrowed(report.filters);
    // The notes, with a line on the register, which each file has its way.
    const about = (register: string): About => ({
      title: 'Sales report',
      period: periodName(report.period),
      comparedWith: periodName(report.previousPeriod),
      filters: report.filters,
      asOf: figuresAsOf(report.refreshedAt),
      preparedAt: now,
      preparedBy,
      notes: [
        'Sales are what the products sold for, without the GST in their prices, less what was refunded.',
        'A payment counts on the day in India it was paid; a refund comes off on the day it was made.',
        ...(narrowed
          ? [
              'Narrowed: every figure counts only these products. Delivery is charged on whole orders, so it is not split by product.',
            ]
          : []),
        register,
        'GST invoice numbers and the CGST, SGST and IGST split come once the company is registered.',
      ],
    });
    let file: Buffer;
    if (query.format === 'csv') {
      const tables = salesTables(data);
      const summary = summaryTable(
        figuresOf(narrowed).map((figure) => ({
          label: figure.label,
          now: figure.pick(report.totals),
          before: figure.pick(report.previousTotals),
          none: figure.none,
        })),
        'Sales report',
        'The period’s figures beside the period before.',
      );
      file = await csvZip(
        aboutLines(
          about(
            'The sales register lists each line sold or refunded: refunds below 0, each order’s delivery charge on its own line.',
          ),
        ),
        [
          summary,
          tables.days,
          tables.products,
          tables.packSizes,
          tables.categories,
          tables.subcategories,
          tables.brands,
          tables.states,
          tables.methods,
          tables.register,
        ],
        now,
      );
    } else if (query.format === 'pdf') {
      file = await salesPdf(
        data,
        about(
          'The sales register, each line sold or refunded, is in the Excel and CSV downloads.',
        ),
      );
    } else {
      file = await salesWorkbook({ ...data, preparedAt: now, preparedBy });
    }
    await this.record(context, 'report.sales_exported', query, {
      registerLines: data.register.length,
    });
    const { extension, type } = SALES_FILES[query.format];
    return {
      fileName: reportFileName(
        'sales',
        report.period,
        report.filters,
        extension,
      ),
      type,
      file,
    };
  }

  async customers(
    query: TabExportQuery,
    context: AuditContext,
    now: Date = new Date(),
  ): Promise<ExportFile> {
    const report = await this.customersReport.customers(query);
    const about: About = {
      title: 'Customers report',
      period: periodName(report.period),
      comparedWith: periodName(report.previousPeriod),
      filters: report.filters,
      asOf: figuresAsOf(report.refreshedAt),
      preparedAt: now,
      preparedBy: await this.preparedBy(context),
      notes: [
        'Customers are counted from their payments, in India’s days: new ones paid for the first time ever, returning ones had paid before.',
        'Customers’ names and emails are not in this download: they are on the Sales page only.',
      ],
    };
    const file =
      query.format === 'pdf'
        ? await customersPdf(report, about)
        : await csvZip(aboutLines(about), customersTables(report), now);
    return this.recorded(context, 'customers', query, report, file);
  }

  async orders(
    query: TabExportQuery,
    context: AuditContext,
    now: Date = new Date(),
  ): Promise<ExportFile> {
    const report = await this.ordersReport.orders(query, now);
    const about: About = {
      title: 'Orders report',
      period: periodName(report.period),
      comparedWith: periodName(report.previousPeriod),
      filters: report.filters,
      asOf: readLive(report.readAt),
      preparedAt: now,
      preparedBy: await this.preparedBy(context),
      notes: [
        'What waits now is now, whatever the period.',
        'The orders placed in the period are counted on their day in India, at the step each is at now.',
      ],
    };
    const file =
      query.format === 'pdf'
        ? await ordersPdf(report, about)
        : await csvZip(aboutLines(about), ordersTables(report), now);
    return this.recorded(context, 'orders', query, report, file);
  }

  async stock(
    query: TabExportQuery,
    context: AuditContext,
    now: Date = new Date(),
  ): Promise<ExportFile> {
    const report = await this.stockReport.stock(query, now);
    const placed =
      report.filters.state !== null || report.filters.method !== null;
    const about: About = {
      title: 'Stock report',
      period: `${periodName(report.period)}, for the rate of sale over its ${report.rateDays} days up to today`,
      comparedWith: null,
      filters: report.filters,
      asOf: readLive(report.readAt),
      preparedAt: now,
      preparedBy: await this.preparedBy(context),
      notes: [
        'The stock is as it is now; the period gives only each pack size’s rate of sale.',
        ...(placed
          ? [
              'A state or a way of paying never narrows the stock: the shop keeps one store for all.',
            ]
          : []),
      ],
    };
    const file =
      query.format === 'pdf'
        ? await stockPdf(report, about)
        : await csvZip(aboutLines(about), stockTables(report), now);
    return this.recorded(context, 'stock', query, report, file);
  }

  // Who prepared the file, by name, for its note.
  private async preparedBy(context: AuditContext): Promise<string> {
    const preparer = context.actorId
      ? await this.prisma.user.findUnique({
          where: { id: context.actorId },
          select: { fullName: true },
        })
      : null;
    return preparer?.fullName ?? 'a Super User';
  }

  private async recorded(
    context: AuditContext,
    name: 'customers' | 'orders' | 'stock',
    query: TabExportQuery,
    report: { period: Period; filters: SalesFilters },
    file: Buffer,
  ): Promise<ExportFile> {
    await this.record(context, `report.${name}_exported`, query, {});
    const { extension, type } = TAB_FILES[query.format];
    return {
      fileName: reportFileName(name, report.period, report.filters, extension),
      type,
      file,
    };
  }

  // The download in the audit log, before the file is sent: the report,
  // its file type, period and filters.
  private async record(
    context: AuditContext,
    action: string,
    query: SalesExportQuery | TabExportQuery,
    extra: Record<string, number>,
  ): Promise<void> {
    const { format, from, to, productId, categoryId, brandId, state, method } =
      query;
    await this.audit.record(this.prisma, {
      ...context,
      action,
      targetType: 'report',
      after: {
        format,
        from,
        to,
        ...(productId ? { productId } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(brandId ? { brandId } : {}),
        ...(state ? { state } : {}),
        ...(method ? { method } : {}),
        ...extra,
      },
    });
  }
}
