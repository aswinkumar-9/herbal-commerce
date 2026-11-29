import { Controller, Get, Header, Query, StreamableFile } from '@nestjs/common';
import type { AuditContext } from '../audit/audit-context';
import { CurrentAuditContext } from '../audit/audit-context.decorator';
import { SuperUserOnly } from '../auth/super-user-only.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  salesExportQuerySchema,
  salesReportQuerySchema,
  tabExportQuerySchema,
} from './reports.schemas';
import type {
  SalesExportQuery,
  SalesReportQuery,
  TabExportQuery,
} from './reports.schemas';
import { CustomersReportService } from './customers-report.service';
import { OrdersReportService } from './orders-report.service';
import {
  type ExportFile,
  ReportExportsService,
} from './report-exports.service';
import { SalesReportService } from './sales-report.service';
import { StockReportService } from './stock-report.service';

// A file to download, named, never kept by a browser or a proxy on the
// way.
function download({ fileName, type, file }: ExportFile): StreamableFile {
  return new StreamableFile(file, {
    type,
    disposition: `attachment; filename="${fileName}"`,
    length: file.length,
  });
}

// The reports, for Super Users only (part 15, ADR 0047): Admins never see
// the shop's takings. A Super User route takes staff tokens only. Reading is
// not audited; a download is, as a file can be passed on.
@SuperUserOnly()
@Controller('staff/reports')
export class StaffReportsController {
  constructor(
    private readonly reports: SalesReportService,
    private readonly exports: ReportExportsService,
    private readonly customersReport: CustomersReportService,
    private readonly ordersReport: OrdersReportService,
    private readonly stockReport: StockReportService,
  ) {}

  // A period's sales, compared with the period before of the same length.
  @Get('sales')
  sales(
    @Query(new ZodValidationPipe(salesReportQuerySchema))
    query: SalesReportQuery,
  ) {
    return this.reports.sales(query);
  }

  // The same period's customers (part 15E): new and returning, those who
  // bought again, the accounts made, and the best customers by name, on
  // the page only.
  @Get('customers')
  customers(
    @Query(new ZodValidationPipe(salesReportQuerySchema))
    query: SalesReportQuery,
  ) {
    return this.customersReport.customers(query);
  }

  // The same period's orders (part 15E), read live: those waiting now at
  // each step, where those placed in the period are now, who cancelled,
  // and the refunds asked for, by status and by reason.
  @Get('orders')
  orders(
    @Query(new ZodValidationPipe(salesReportQuerySchema))
    query: SalesReportQuery,
  ) {
    return this.ordersReport.orders(query);
  }

  // The stock now (part 15E), read live: what is out or low, how many days
  // each pack size lasts at the period's rate of sale, and the batches
  // near the end of their selling life. A state or a way of paying never
  // narrows it.
  @Get('stock')
  stock(
    @Query(new ZodValidationPipe(salesReportQuerySchema))
    query: SalesReportQuery,
  ) {
    return this.stockReport.stock(query);
  }

  // The sales report as an Excel file, with every day, every grouping and
  // the register of each line sold or refunded, or since part 15F as CSV
  // files in a zip.
  @Get('sales/export')
  @Header('Cache-Control', 'no-store')
  async exportSales(
    @Query(new ZodValidationPipe(salesExportQuerySchema))
    query: SalesExportQuery,
    @CurrentAuditContext() context: AuditContext,
  ): Promise<StreamableFile> {
    return download(await this.exports.sales(query, context));
  }

  // The customers report as CSV files in a zip (part 15F), without the
  // best customers' names and emails.
  @Get('customers/export')
  @Header('Cache-Control', 'no-store')
  async exportCustomers(
    @Query(new ZodValidationPipe(tabExportQuerySchema))
    query: TabExportQuery,
    @CurrentAuditContext() context: AuditContext,
  ): Promise<StreamableFile> {
    return download(await this.exports.customers(query, context));
  }

  // The orders report as CSV files in a zip (part 15F), read live.
  @Get('orders/export')
  @Header('Cache-Control', 'no-store')
  async exportOrders(
    @Query(new ZodValidationPipe(tabExportQuerySchema))
    query: TabExportQuery,
    @CurrentAuditContext() context: AuditContext,
  ): Promise<StreamableFile> {
    return download(await this.exports.orders(query, context));
  }

  // The stock report as CSV files in a zip (part 15F), read live.
  @Get('stock/export')
  @Header('Cache-Control', 'no-store')
  async exportStock(
    @Query(new ZodValidationPipe(tabExportQuerySchema))
    query: TabExportQuery,
    @CurrentAuditContext() context: AuditContext,
  ): Promise<StreamableFile> {
    return download(await this.exports.stock(query, context));
  }
}
