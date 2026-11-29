import { RequestMethod } from '@nestjs/common';
import {
  HEADERS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { STAFF_ONLY } from '../auth/staff-only.decorator';
import { SUPER_USER_ONLY } from '../auth/super-user-only.decorator';
import type { CustomersReportService } from './customers-report.service';
import type { OrdersReportService } from './orders-report.service';
import type { ReportExportsService } from './report-exports.service';
import type { SalesReportService } from './sales-report.service';
import type { StockReportService } from './stock-report.service';
import { StaffReportsController } from './staff-reports.controller';

describe('StaffReportsController', () => {
  it('serves the stock beside a period’s sales at GET /v1/staff/reports/stock', async () => {
    const report = { totals: {} };
    const stock = { stock: jest.fn().mockResolvedValue(report) };
    const controller = new StaffReportsController(
      {} as SalesReportService,
      {} as ReportExportsService,
      {} as CustomersReportService,
      {} as OrdersReportService,
      stock as unknown as StockReportService,
    );

    const period = {
      from: '2026-11-01',
      to: '2026-11-25',
      brandId: '7d6c5b4a-3f2e-4d1c-8b0a-9f8e7d6c5b41',
    };
    await expect(controller.stock(period)).resolves.toBe(report);
    expect(stock.stock).toHaveBeenCalledWith(period);
    const handler = (
      StaffReportsController.prototype as unknown as Record<string, object>
    ).stock;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('stock');
  });

  it('serves a period’s orders at GET /v1/staff/reports/orders', async () => {
    const report = { totals: {} };
    const orders = { orders: jest.fn().mockResolvedValue(report) };
    const controller = new StaffReportsController(
      {} as SalesReportService,
      {} as ReportExportsService,
      {} as CustomersReportService,
      orders as unknown as OrdersReportService,
      {} as StockReportService,
    );

    const period = {
      from: '2026-11-01',
      to: '2026-11-25',
      method: 'UPI' as const,
      unit: 'week' as const,
    };
    await expect(controller.orders(period)).resolves.toBe(report);
    expect(orders.orders).toHaveBeenCalledWith(period);
    const handler = (
      StaffReportsController.prototype as unknown as Record<string, object>
    ).orders;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('orders');
  });

  it('serves a period’s customers at GET /v1/staff/reports/customers', async () => {
    const report = { totals: {} };
    const customers = { customers: jest.fn().mockResolvedValue(report) };
    const controller = new StaffReportsController(
      {} as SalesReportService,
      {} as ReportExportsService,
      customers as unknown as CustomersReportService,
      {} as OrdersReportService,
      {} as StockReportService,
    );

    const period = {
      from: '2026-11-01',
      to: '2026-11-25',
      state: 'Kerala' as const,
    };
    await expect(controller.customers(period)).resolves.toBe(report);
    expect(customers.customers).toHaveBeenCalledWith(period);
    const handler = (
      StaffReportsController.prototype as unknown as Record<string, object>
    ).customers;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('customers');
  });

  it('serves a period’s sales at GET /v1/staff/reports/sales, for Super Users only, which takes staff tokens only', async () => {
    const report = { totals: {} };
    const reports = { sales: jest.fn().mockResolvedValue(report) };
    const controller = new StaffReportsController(
      reports as unknown as SalesReportService,
      {} as ReportExportsService,
      {} as CustomersReportService,
      {} as OrdersReportService,
      {} as StockReportService,
    );

    const period = { from: '2026-11-01', to: '2026-11-25' };
    await expect(controller.sales(period)).resolves.toBe(report);
    expect(reports.sales).toHaveBeenCalledWith(period);

    const handler = (
      StaffReportsController.prototype as unknown as Record<string, object>
    ).sales;
    expect(Reflect.getMetadata(PATH_METADATA, StaffReportsController)).toBe(
      'staff/reports',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('sales');
    const reflector = new Reflector();
    expect(reflector.get(STAFF_ONLY, StaffReportsController)).toBe(true);
    expect(reflector.get(SUPER_USER_ONLY, StaffReportsController)).toBe(true);
  });

  it('gives the same as an Excel file at GET /v1/staff/reports/sales/export, never kept on the way', async () => {
    const file = Buffer.from('xlsx');
    const exports = {
      sales: jest.fn().mockResolvedValue({
        fileName: 'herbal-commerce-sales-2026-11-01-to-2026-11-25.xlsx',
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        file,
      }),
    };
    const controller = new StaffReportsController(
      {} as SalesReportService,
      exports as unknown as ReportExportsService,
      {} as CustomersReportService,
      {} as OrdersReportService,
      {} as StockReportService,
    );
    const context = { actorId: 'staff-1', ip: '203.0.113.7', requestId: 'r1' };

    const query = {
      from: '2026-11-01',
      to: '2026-11-25',
      format: 'xlsx' as const,
    };
    const streamed = await controller.exportSales(query, context);
    expect(exports.sales).toHaveBeenCalledWith(query, context);
    expect(streamed.getHeaders()).toEqual({
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition:
        'attachment; filename="herbal-commerce-sales-2026-11-01-to-2026-11-25.xlsx"',
      length: 4,
    });

    const handler = (
      StaffReportsController.prototype as unknown as Record<string, object>
    ).exportSales;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('sales/export');
    expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
      { name: 'Cache-Control', value: 'no-store' },
    ]);
  });

  it.each([
    ['customers', 'exportCustomers'],
    ['orders', 'exportOrders'],
    ['stock', 'exportStock'],
  ] as const)(
    'gives the %s report as CSV files in a zip at GET /v1/staff/reports/%s/export, never kept on the way',
    async (report, method) => {
      const file = Buffer.from('zip!');
      const fileName = `herbal-commerce-${report}-2026-11-01-to-2026-11-25.zip`;
      const exports = {
        [report]: jest
          .fn()
          .mockResolvedValue({ fileName, type: 'application/zip', file }),
      };
      const controller = new StaffReportsController(
        {} as SalesReportService,
        exports as unknown as ReportExportsService,
        {} as CustomersReportService,
        {} as OrdersReportService,
        {} as StockReportService,
      );
      const context = {
        actorId: 'staff-1',
        ip: '203.0.113.7',
        requestId: 'r1',
      };

      const query = {
        from: '2026-11-01',
        to: '2026-11-25',
        format: 'csv' as const,
      };
      const streamed = await controller[method](query, context);
      expect(exports[report]).toHaveBeenCalledWith(query, context);
      expect(streamed.getHeaders()).toEqual({
        type: 'application/zip',
        disposition: `attachment; filename="${fileName}"`,
        length: 4,
      });

      const handler = (
        StaffReportsController.prototype as unknown as Record<string, object>
      )[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
        RequestMethod.GET,
      );
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(
        `${report}/export`,
      );
      expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
        { name: 'Cache-Control', value: 'no-store' },
      ]);
    },
  );
});
