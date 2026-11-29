import {
  BAR_WORDS,
  barColumns,
  barsWithEnds,
  brandName,
  changeOf,
  type Column,
  isNarrowed,
  METHOD_NAMES,
  NOT_RECORDED,
  type ReportTable,
  sum,
  tableOf,
  WEEKDAYS,
} from './report-tables';
import type { GroupFigures, PlaceFigures, SalesDetail } from './sales-detail';
import type {
  RegisterLine,
  SalesDay,
  SalesReport,
  SalesTotals,
} from './sales-report.service';

// The sales report's tables (part 15D, ADR 0047), made once since part 15F
// for the Excel workbook, the CSV files and the PDF: each day, each
// grouping in full beside the period before, and the register of every
// line sold or refunded.

export interface SalesTablesInput {
  report: SalesReport;
  days: SalesDay[];
  detail: SalesDetail;
  register: RegisterLine[];
}

export const NET = 'Net sales';
export const BEFORE = 'Net sales, period before';
const CHANGE_SHARE = 'Change (%)';

// What a table's amounts are, in any file.
export const AMOUNTS =
  'Amounts in rupees, without GST unless a column says so.';

// A headline figure, beside the period before.
export interface Figure {
  label: string;
  shown: 'rupees' | 'count';
  pick: (totals: SalesTotals) => number | null;
  // What a figure that has none says.
  none: string;
}

export function figuresOf(narrowed: boolean): Figure[] {
  return [
    {
      label: 'Sales (without GST, less refunds)',
      shown: 'rupees',
      pick: (t) => t.salesRupees,
      none: '',
    },
    { label: 'GST', shown: 'rupees', pick: (t) => t.gstRupees, none: '' },
    {
      label: 'Delivery',
      shown: 'rupees',
      pick: (t) => t.deliveryRupees,
      none: 'Not split by product',
    },
    {
      label: narrowed
        ? 'Paid for these (with GST)'
        : 'Paid in all (with GST and delivery)',
      shown: 'rupees',
      pick: (t) => t.paidRupees,
      none: '',
    },
    { label: 'Orders', shown: 'count', pick: (t) => t.orders, none: '' },
    {
      label: 'Average order (without GST, before refunds)',
      shown: 'rupees',
      pick: (t) => t.averageOrderRupees,
      none: 'No orders',
    },
    {
      label: 'Orders refunded',
      shown: 'count',
      pick: (t) => t.refundedOrders,
      none: '',
    },
    {
      label: 'Refunds',
      shown: 'rupees',
      pick: (t) => t.refundedRupees,
      none: '',
    },
    {
      label: 'New customers',
      shown: 'count',
      pick: (t) => t.newCustomers,
      none: '',
    },
    {
      label: 'Returning customers',
      shown: 'count',
      pick: (t) => t.returningCustomers,
      none: '',
    },
  ];
}

// The headline figures as a table: each beside the period before, and the
// change.
export function summaryTable(
  figures: readonly {
    label: string;
    now: number | null;
    before: number | null;
    none: string;
  }[],
  title: string,
  note: string,
): ReportTable {
  return tableOf({
    sheet: 'Summary',
    title,
    note,
    columns: [
      { name: 'Figure', width: 44, value: (figure) => figure.label },
      {
        name: 'This period',
        width: 18,
        shown: 'count',
        value: (figure) => figure.now ?? (figure.none || null),
      },
      {
        name: 'Period before',
        width: 18,
        shown: 'count',
        value: (figure) => figure.before ?? (figure.none || null),
      },
      {
        name: 'Change',
        width: 16,
        shown: 'count',
        value: (figure) =>
          figure.now !== null && figure.before !== null
            ? figure.now - figure.before
            : null,
      },
      {
        name: CHANGE_SHARE,
        width: 12,
        shown: 'change',
        value: (figure) => changeOf(figure.now, figure.before),
      },
    ],
    items: figures,
    empty: 'No figures.',
  });
}

// The share of the period's net sales, the period before's, and the
// change, after a grouping's own figures.
function comparing<
  T extends { salesRupees: number; previousSalesRupees: number },
>(items: T[]): Column<T>[] {
  const total = sum(items, (item) => item.salesRupees);
  return [
    {
      name: 'Share of net sales',
      width: 11,
      shown: 'share',
      value: (item) => (total > 0 ? item.salesRupees / total : null),
      total: 'sum',
    },
    {
      name: BEFORE,
      width: 15,
      shown: 'rupees',
      value: (item) => item.previousSalesRupees,
      total: 'sum',
    },
    {
      name: 'Change',
      width: 13,
      shown: 'rupees',
      value: (item) => item.salesRupees - item.previousSalesRupees,
      total: 'sum',
    },
    {
      name: CHANGE_SHARE,
      width: 11,
      shown: 'change',
      value: (item) => changeOf(item.salesRupees, item.previousSalesRupees),
      total: 'change',
    },
  ];
}

// What a grouping sold and what went back, in packs and rupees.
function sold<
  T extends Omit<GroupFigures, 'previousSalesRupees'>,
>(): Column<T>[] {
  return [
    {
      name: 'Packs sold',
      width: 10,
      shown: 'count',
      value: (item) => item.soldPacks,
      total: 'sum',
    },
    {
      name: 'Packs refunded',
      width: 10,
      shown: 'count',
      value: (item) => item.refundedPacks,
      total: 'sum',
    },
    {
      name: 'Gross sales',
      width: 13,
      shown: 'rupees',
      value: (item) => item.grossRupees,
      total: 'sum',
    },
    {
      name: 'Refunds',
      width: 12,
      shown: 'rupees',
      value: (item) => item.refundRupees,
      total: 'sum',
    },
    {
      name: NET,
      width: 13,
      shown: 'rupees',
      value: (item) => item.salesRupees,
      total: 'sum',
    },
    {
      name: 'GST',
      width: 11,
      shown: 'rupees',
      value: (item) => item.gstRupees,
      total: 'sum',
    },
    {
      name: 'Net sales with GST',
      width: 13,
      shown: 'rupees',
      value: (item) => item.salesRupees + item.gstRupees,
      total: 'sum',
    },
  ];
}

const productsSold = <T extends { products: number }>(): Column<T> => ({
  name: 'Products sold',
  width: 10,
  shown: 'count',
  value: (item) => item.products,
});

function dayTable(input: SalesTablesInput): ReportTable {
  const narrowed = isNarrowed(input.report.filters);
  const columns: Column<SalesDay>[] = [
    { name: 'Date', width: 13, shown: 'day', value: (day) => day.day },
    {
      name: 'Day',
      width: 6,
      value: (day) =>
        WEEKDAYS[new Date(`${day.day}T00:00:00.000Z`).getUTCDay()] ?? '',
    },
    {
      name: 'Orders',
      width: 9,
      shown: 'count',
      value: (day) => day.orders,
      total: 'sum',
    },
    {
      name: NET,
      width: 13,
      shown: 'rupees',
      value: (day) => day.salesRupees,
      total: 'sum',
    },
    {
      name: 'GST',
      width: 11,
      shown: 'rupees',
      value: (day) => day.gstRupees,
      total: 'sum',
    },
    ...(narrowed
      ? []
      : [
          {
            name: 'Delivery',
            width: 11,
            shown: 'rupees' as const,
            value: (day: SalesDay) => day.deliveryRupees ?? 0,
            total: 'sum' as const,
          },
        ]),
    {
      name: narrowed ? 'Paid for these' : 'Paid',
      width: 13,
      shown: 'rupees',
      value: (day) => day.paidRupees,
      total: 'sum',
    },
    {
      name: 'Orders refunded',
      width: 10,
      shown: 'count',
      value: (day) => day.refundedOrders,
      total: 'sum',
    },
    {
      name: 'Refunds',
      width: 12,
      shown: 'rupees',
      value: (day) => day.refundedRupees,
      total: 'sum',
    },
  ];
  return tableOf({
    sheet: 'Sales by day',
    title: 'Sales by day',
    note: AMOUNTS,
    columns,
    items: input.days,
    empty: 'No days in this period.',
  });
}

function productTable(input: SalesTablesInput): ReportTable {
  type Product = SalesDetail['products'][number];
  const products = input.detail.products;
  return tableOf<Product>({
    sheet: 'Products',
    title: 'Sales by product',
    note: AMOUNTS,
    columns: [
      { name: 'Product', width: 32, value: (product) => product.name },
      {
        name: 'Category',
        width: 18,
        value: (product) => product.categoryName ?? NOT_RECORDED,
      },
      {
        name: 'Subcategory',
        width: 18,
        value: (product) => product.subcategoryName ?? '',
      },
      {
        name: 'Brand',
        width: 16,
        value: (product) =>
          brandName({ name: product.brandName, recorded: product.recorded }),
      },
      ...sold<Product>(),
      ...comparing(products),
    ],
    items: products,
    empty: 'Nothing was sold in this period or the one before.',
  });
}

// Each SKU's lines in the register: what it sold and what went back, named
// as it last sold.
export interface PackSize extends Omit<GroupFigures, 'previousSalesRupees'> {
  sku: string;
  name: string;
  categoryName: string | null;
  subcategoryName: string | null;
  brandName: string | null;
  gstRate: number;
}
export function packSizesOf(register: RegisterLine[]): PackSize[] {
  const found = new Map<string, PackSize>();
  for (const line of register) {
    if (!line.product) {
      continue;
    }
    const size = found.get(line.product.sku) ?? {
      sku: line.product.sku,
      name: '',
      categoryName: null,
      subcategoryName: null,
      brandName: null,
      gstRate: 0,
      soldPacks: 0,
      refundedPacks: 0,
      grossRupees: 0,
      refundRupees: 0,
      salesRupees: 0,
      gstRupees: 0,
    };
    // The register is oldest first: the last line names it.
    Object.assign(size, {
      name: line.product.name,
      categoryName: line.product.categoryName,
      subcategoryName: line.product.subcategoryName,
      brandName: line.product.brandName,
      gstRate: line.product.gstRate,
    });
    if (line.kind === 'SALE') {
      size.soldPacks += line.packs;
      size.grossRupees += line.priceRupees;
    } else {
      size.refundedPacks -= line.packs;
      size.refundRupees -= line.priceRupees;
    }
    size.salesRupees += line.priceRupees;
    size.gstRupees += line.gstRupees;
    found.set(line.product.sku, size);
  }
  return [...found.values()].sort(
    (a, b) => b.salesRupees - a.salesRupees || a.sku.localeCompare(b.sku),
  );
}

function packSizeTable(sizes: PackSize[]): ReportTable {
  const total = sum(sizes, (size) => size.salesRupees);
  return tableOf<PackSize>({
    sheet: 'Pack sizes',
    title: 'Sales by pack size (SKU)',
    note: `${AMOUNTS} From the sales register: this period only.`,
    columns: [
      { name: 'SKU', width: 16, value: (size) => size.sku },
      { name: 'Product', width: 30, value: (size) => size.name },
      {
        name: 'Category',
        width: 18,
        value: (size) => size.categoryName ?? NOT_RECORDED,
      },
      {
        name: 'Subcategory',
        width: 18,
        value: (size) => size.subcategoryName ?? '',
      },
      {
        name: 'Brand',
        width: 16,
        value: (size) =>
          brandName({
            name: size.brandName,
            recorded: size.categoryName !== null,
          }),
      },
      {
        name: 'GST rate',
        width: 8,
        shown: 'rate',
        value: (size) => size.gstRate,
      },
      ...sold<PackSize>(),
      {
        name: 'Share of net sales',
        width: 11,
        shown: 'share',
        value: (size) => (total > 0 ? size.salesRupees / total : null),
        total: 'sum',
      },
    ],
    items: sizes,
    empty: 'Nothing was sold in this period.',
  });
}

function categoryTables(input: SalesTablesInput): {
  categories: ReportTable;
  subcategories: ReportTable;
} {
  type Category = SalesDetail['categories'][number];
  type Subcategory = SalesDetail['subcategories'][number];
  const { categories, subcategories } = input.detail;
  const empty = 'Nothing was sold in this period or the one before.';
  return {
    categories: tableOf<Category>({
      sheet: 'Categories',
      title: 'Sales by category',
      note: `${AMOUNTS} A category's sales include its subcategories'.`,
      columns: [
        {
          name: 'Category',
          width: 24,
          value: (category) => category.name ?? NOT_RECORDED,
        },
        productsSold<Category>(),
        ...sold<Category>(),
        ...comparing(categories),
      ],
      items: categories,
      empty,
    }),
    subcategories: tableOf<Subcategory>({
      sheet: 'Subcategories',
      title: 'Sales by subcategory',
      note: `${AMOUNTS} Each category's subcategories, and what sold in it directly, add up to it.`,
      columns: [
        {
          name: 'Category',
          width: 22,
          value: (subcategory) => subcategory.categoryName ?? NOT_RECORDED,
        },
        {
          name: 'Subcategory',
          width: 24,
          value: (subcategory) =>
            subcategory.subcategoryId !== null
              ? (subcategory.name ?? NOT_RECORDED)
              : subcategory.categoryId !== null
                ? 'Not in a subcategory'
                : '',
        },
        productsSold<Subcategory>(),
        ...sold<Subcategory>(),
        ...comparing(subcategories),
      ],
      items: subcategories,
      empty,
    }),
  };
}

function brandTable(input: SalesTablesInput): ReportTable {
  type Brand = SalesDetail['brands'][number];
  const { brands } = input.detail;
  return tableOf<Brand>({
    sheet: 'Brands',
    title: 'Sales by brand',
    note: AMOUNTS,
    columns: [
      { name: 'Brand', width: 22, value: brandName },
      productsSold<Brand>(),
      ...sold<Brand>(),
      ...comparing(brands),
    ],
    items: brands,
    empty: 'Nothing was sold in this period or the one before.',
  });
}

// A state's or a payment method's orders and what they came to.
function placeColumns<T extends PlaceFigures>(
  narrowed: boolean,
  items: T[],
): Column<T>[] {
  return [
    {
      name: 'Orders',
      width: 9,
      shown: 'count',
      value: (item) => item.orders,
      total: 'sum',
    },
    {
      name: 'Gross sales',
      width: 13,
      shown: 'rupees',
      value: (item) => item.grossRupees,
      total: 'sum',
    },
    {
      name: 'Refunds',
      width: 12,
      shown: 'rupees',
      value: (item) => item.refundRupees,
      total: 'sum',
    },
    {
      name: NET,
      width: 13,
      shown: 'rupees',
      value: (item) => item.salesRupees,
      total: 'sum',
    },
    {
      name: 'GST',
      width: 11,
      shown: 'rupees',
      value: (item) => item.gstRupees,
      total: 'sum',
    },
    ...(narrowed
      ? []
      : [
          {
            name: 'Delivery',
            width: 11,
            shown: 'rupees' as const,
            value: (item: T) => item.deliveryRupees ?? 0,
            total: 'sum' as const,
          },
        ]),
    {
      name: narrowed
        ? 'Paid for these (with GST)'
        : 'Paid (with GST and delivery)',
      width: 14,
      shown: 'rupees',
      value: (item) => item.paidRupees,
      total: 'sum',
    },
    ...comparing(items),
  ];
}

function placeTables(input: SalesTablesInput): {
  states: ReportTable;
  methods: ReportTable;
} {
  type State = SalesDetail['states'][number];
  type Method = SalesDetail['methods'][number];
  const narrowed = isNarrowed(input.report.filters);
  const { states, methods } = input.detail;
  const empty = 'Nothing was sold in this period or the one before.';
  return {
    states: tableOf<State>({
      sheet: 'States',
      title: 'Sales by state delivered to',
      note: AMOUNTS,
      columns: [
        { name: 'State', width: 22, value: (state) => state.state },
        ...placeColumns(narrowed, states),
      ],
      items: states,
      empty,
    }),
    methods: tableOf<Method>({
      sheet: 'Payment methods',
      title: 'Sales by payment method',
      note: AMOUNTS,
      columns: [
        {
          name: 'Payment method',
          width: 18,
          value: (method) =>
            method.method ? METHOD_NAMES[method.method] : NOT_RECORDED,
        },
        ...placeColumns(narrowed, methods),
      ],
      items: methods,
      empty,
    }),
  };
}

function typeName(line: RegisterLine): string {
  if (line.product === null) {
    return line.kind === 'SALE' ? 'Delivery charge' : 'Delivery refunded';
  }
  return line.kind === 'SALE' ? 'Sale' : 'Refund';
}

function registerTable(input: SalesTablesInput): ReportTable {
  return tableOf<RegisterLine>({
    sheet: 'Sales register',
    title: 'Sales register',
    note: 'Each line sold or refunded, at its time in India, oldest first: refunds below 0, each order’s delivery charge on its own line.',
    columns: [
      {
        name: 'Date and time (India)',
        width: 18,
        shown: 'moment',
        value: (line) => line.at,
      },
      { name: 'Type', width: 16, value: typeName },
      { name: 'Order', width: 13, value: (line) => line.reference },
      { name: 'Product', width: 30, value: (line) => line.product?.name ?? '' },
      { name: 'SKU', width: 14, value: (line) => line.product?.sku ?? '' },
      {
        name: 'Category',
        width: 18,
        value: (line) =>
          line.product?.categoryName ?? (line.product ? NOT_RECORDED : ''),
      },
      {
        name: 'Subcategory',
        width: 18,
        value: (line) => line.product?.subcategoryName ?? '',
      },
      {
        name: 'Brand',
        width: 16,
        value: (line) =>
          line.product
            ? brandName({
                name: line.product.brandName,
                recorded: line.product.categoryName !== null,
              })
            : '',
      },
      { name: 'State', width: 16, value: (line) => line.state },
      {
        name: 'Payment method',
        width: 14,
        value: (line) =>
          line.method ? METHOD_NAMES[line.method] : NOT_RECORDED,
      },
      {
        name: 'Packs',
        width: 8,
        shown: 'count',
        value: (line) => (line.product ? line.packs : null),
        total: 'sum',
      },
      {
        name: 'Price without GST',
        width: 13,
        shown: 'rupees',
        value: (line) => line.priceRupees,
        total: 'sum',
      },
      {
        name: 'GST rate',
        width: 8,
        shown: 'rate',
        value: (line) => (line.product ? line.product.gstRate : null),
      },
      {
        name: 'GST',
        width: 11,
        shown: 'rupees',
        value: (line) => line.gstRupees,
        total: 'sum',
      },
      {
        name: 'Total',
        width: 13,
        shown: 'rupees',
        value: (line) => line.totalRupees,
        total: 'sum',
      },
    ],
    items: input.register,
    empty: 'Nothing was sold or refunded in this period.',
  });
}

export interface SalesTables {
  days: ReportTable;
  products: ReportTable;
  packSizes: ReportTable;
  categories: ReportTable;
  subcategories: ReportTable;
  brands: ReportTable;
  states: ReportTable;
  methods: ReportTable;
  register: ReportTable;
}

// Every table of the sales report, in the order the files show them.
export function salesTables(
  input: SalesTablesInput,
  sizes: PackSize[] = packSizesOf(input.register),
): SalesTables {
  const { categories, subcategories } = categoryTables(input);
  const { states, methods } = placeTables(input);
  return {
    days: dayTable(input),
    products: productTable(input),
    packSizes: packSizeTable(sizes),
    categories,
    subcategories,
    brands: brandTable(input),
    states,
    methods,
    register: registerTable(input),
  };
}

// The sales of each bar of the page's chart, a day, a week, a month, a
// quarter or a financial year, beside the same days of the period before:
// for the PDF, which follows the page.
export function seriesTable(report: SalesReport): ReportTable {
  type Bar = SalesReport['series']['points'][number] & { end: string };
  const unit = BAR_WORDS[report.series.unit];
  return tableOf<Bar>({
    sheet: 'Sales over time',
    title: `Net sales each ${unit}`,
    note: `${AMOUNTS} The period before is the same days, as many days earlier as the period is long.`,
    columns: [
      ...barColumns<Bar>(report.series.unit),
      {
        name: 'Orders',
        width: 9,
        shown: 'count',
        value: (bar) => bar.orders,
        total: 'sum',
      },
      {
        name: NET,
        width: 13,
        shown: 'rupees',
        value: (bar) => bar.salesRupees,
        total: 'sum',
      },
      {
        name: 'Orders, period before',
        width: 10,
        shown: 'count',
        value: (bar) => bar.previous.orders,
        total: 'sum',
      },
      {
        name: BEFORE,
        width: 15,
        shown: 'rupees',
        value: (bar) => bar.previous.salesRupees,
        total: 'sum',
      },
      {
        name: 'Change',
        width: 13,
        shown: 'rupees',
        value: (bar) => bar.salesRupees - bar.previous.salesRupees,
        total: 'sum',
      },
      {
        name: CHANGE_SHARE,
        width: 11,
        shown: 'change',
        value: (bar) => changeOf(bar.salesRupees, bar.previous.salesRupees),
        total: 'change',
      },
    ],
    items: barsWithEnds(report.series.points, report.period),
    empty: 'No bars in this period.',
  });
}
