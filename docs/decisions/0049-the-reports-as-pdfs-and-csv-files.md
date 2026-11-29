# 0049. The reports as PDFs and CSV files

- Status: Accepted and implemented (part 15F)
- Date: 2026-11-29

## Context

Part 15D let Super Users download the sales report as an Excel workbook (ADR 0047). Part 15E added the Customers, Orders and Stock tabs, and their downloads were left for part 15F (ADR 0048). Section 10.1 of the requirements asks for:
- PDF, Excel and CSV;
- PDFs made by the API, so they look the same every time;
- each export written to the audit log;
- no cell a spreadsheet could run as a formula.

The owner's choices for part 15F, on 2026-11-28:
- **the API makes the PDFs with pdfmake** (0.3.15). The other options were pdfkit alone, a headless Chrome on the server, and CSV files only, with no PDF yet;
- **every tab gets a PDF and CSV files,** and the sales report keeps its Excel file;
- **a report's CSV files come together in one `.zip`;**
- **a PDF is laid out like its page:**
  - A4, with the period and the filters;
  - the tiles beside the period before, and the charts;
  - then every table in full;
  - page numbers;
- **the top customers' names and emails are in no file;**
- **every download is in the audit log.**

## Decision

### The downloads

- **Four routes,** each for Super Users only, on the reports' controller (`@SuperUserOnly()`, staff tokens only):
  - `GET /v1/staff/reports/sales/export`;
  - `GET /v1/staff/reports/customers/export`;
  - `GET /v1/staff/reports/orders/export`;
  - `GET /v1/staff/reports/stock/export`.
- **Each takes its report's parameters,** with the same rules and errors: the period of at most 3660 days, the bars (at most 366), and the filters. It also takes `format`:
  - the sales report: `xlsx` (the default, as in part 15D), `csv` or `pdf`;
  - the other three: `csv` or `pdf`, which must be given.
- **Each file is made in memory** from the same read as its page (ADR 0047, ADR 0048).
- **The answer** is `Cache-Control: no-store`, an attachment named `herbal-commerce-<report>-<from>-to-<to>`:
  - with `-narrowed` when a filter is chosen;
  - ending `.pdf`, `.xlsx` or `.zip`.
- **The sales report's three files share one read,** with its register. So a period with more than 100,000 lines sold or refunded is refused for each of them, the PDF too, though the PDF holds no register.

### CSV files, in a zip

- **One `.zip` per download,** made with `jszip`, already in the API since part 15D:
  - `00-about.txt` first:
    - the report, the period and the period it is compared with;
    - what it is narrowed to, or "All sales";
    - when its figures are from: "Figures as of" for the sales and customers reports, which read the summaries, and "Read live" for the orders and stock reports;
    - who prepared it, and when;
    - the report's notes, and how its files read;
  - then one CSV file per table, numbered in the page's order, such as `02-sales-by-day.csv`.
- **The tables are described once** (`reports/report-tables.ts`, `sales-tables.ts` and `tab-tables.ts`). The Excel file, the CSV files and the PDF each write them their own way.
- **Each CSV file:**
  - is UTF-8 with a byte-order mark, so Excel reads ₹ and accented names. Its lines end with CRLF;
  - quotes a field that holds a comma, a quote or a line break, and doubles its quotes;
  - starts with a header row of column names. A column of percentages, such as 12.5, has `(%)` after its name;
  - writes days as `2026-11-25` and times as `2026-11-25 14:30`, India time, and amounts in whole rupees;
  - has no total row, so a program adds up only what it reads.
- **No text can start a formula:** each one goes through `safeText`, as in the Excel file (ADR 0047).
- **What each zip holds:**
  - **the sales report:** the summary, sales by day, the products, pack sizes, categories, subcategories, brands, states and payment methods, and the sales register. These are the Excel file's sheets, without its dashboard;
  - **the customers report:** the summary, and the customers in each bar;
  - **the orders report:** what waits now, the orders placed in the period, the orders in each bar, and the refunds by status and by reason;
  - **the stock report:** the summary, every pack size against its sales, and the batches running out of shelf life.

### PDFs, made by the API

- **pdfmake, on A4,** in Poppins, as the console and the website use:
  - the fonts are kept with the API in `apps/api/assets/fonts`, under their licence, the SIL Open Font License (`OFL.txt`);
  - they are Fontsource's Latin subset, regular and semibold, and its Latin extras for ₹ and accented names. Each is a font of its own, so a text's other characters are written in the extras.
- **Nothing is fetched or read from disk while a PDF is made.** The fonts are read into memory once, and pdfmake's URL and local file policies refuse everything else.
- **The first pages, upright,** follow the page:
  - the report's name, the period, the period compared with, what it is narrowed to, "Figures as of" or "Read live", and who prepared it;
  - the tiles, each beside the period before;
  - the charts;
  - the best of each list, then the notes.
- **Each list ends with the page of its table in full,** such as "The full list: “Sales by product”, page 4".
- **Then every table in full,** on landscape pages:
  - its title, its note and its column names repeat on each page;
  - its total comes first, under the names;
  - a table of up to 31 rows, a month of days, is kept on one page.
- **Each page after the first** is headed with the report and its period. Every page ends with who prepared it and when, and "Page n of N".
- **The charts are drawn from numbers,** like the console's: columns and a line beside the period before, as SVG the API writes, and the lists' bars as plain shapes. No name becomes markup.
- **What each PDF holds:**
  - **the sales report:** the page's tiles, the chart of each bar, and the best 10 products, categories, brands, states and payment methods.
    - Then the tables: each bar, the products, pack sizes, categories, subcategories, brands, states and payment methods.
    - The register is not in it, and its note says it is in the Excel and CSV files;
  - **the customers report:** the five tiles, and a line of the customers beside the period before. Then the customers in each bar;
  - **the orders report:**
    - "Waiting now", each step with when its oldest order got there. Failed refunds are in red;
    - the orders placed in the period, with a line, where they are now and who cancelled them;
    - the refunds asked for, by status and by why;
    - then all five tables;
  - **the stock report:**
    - out of stock, low, the packs that may be sold, what they are worth, and the packs too near expiry to sell. Out of stock and too near expiry are in red when any;
    - the 10 pack sizes with the fewest days of cover;
    - then "Out of stock or low", every pack size against its sales, and the batches running out of shelf life.

### The console's Download menu

- **"Download", on every tab of the Sales page,** opens a menu of that tab's report, "The sales report as …":
  - the sales report, on Overview and on Places and catalog: PDF, Excel or CSV files;
  - the customers, orders and stock reports: PDF or CSV files.

  Each choice says what its file holds. The customers report's choices say "Never names a customer."
- **The page's period, filters and bars go with it.** The stock has no bars.
- **While the file is made,** the button says "Preparing the PDF…", "Preparing the Excel file…" or "Preparing the CSV files…".
  - Then a message names the saved file.
  - If the file can't be made, the page says "The file could not be made", and why.
- **The menu closes** on a choice, on Escape (with the focus back on Download), on a click elsewhere, or when the keyboard's focus leaves it.
- **It is in the console's glass look,** and stays on the screen at phone width.
- **It replaces part 15D's "Download as Excel",** which saved the sales report on every tab.

### The audit log

- **Every download is recorded before its file is sent.** Part 15D recorded `report.sales_exported`. This part adds:
  - `report.customers_exported`;
  - `report.orders_exported`;
  - `report.stock_exported`.

  Each entry has the file's `format`, the period and any filter. The sales report's also has its register's number of lines.
- **"Reports downloaded"** in the console's audit log shows them all, such as "… downloaded the customers report of 1–25 Nov 2026 as CSV files". A narrowed one ends ", narrowed to a state", for example. An entry's details name the file (PDF, Excel or CSV files), and the state or payment method when one was chosen.

### No customer is named

- **No file names a customer.** The customers report's PDF and CSV files leave the top customers out, as every sales file leaves out names, emails, phones and addresses. Tests check each customers file for a name and an email.
- **The customers files say so,** in the console's choices and in their notes.

### Unchanged

- **The database:** no migration.
- **The reports, their pages and the summaries** (ADR 0046 to ADR 0048).
- **The Excel workbook:** its sheets are the same, and only its tables' descriptions moved, to be shared.

## The checks

- **API:**
  - 1417 tests in 129 suites, 123 tests and 5 suites of them new;
  - the type check and the lint pass;
  - the smoke test has 106 checks, 3 of them new: a customer's token can download none of the customers, orders and stock reports.
- **Console:** 983 tests in 70 files. Every build is checked for its security policy.
- **The design system:** unchanged, 203 tests.
- **Each PDF was looked at,** with a month, a long period, a narrowed report and a quiet one:
  - the page numbers each list points to;
  - the tables split across pages;
  - ₹ and the charts.
- **The largest PDF,** 366 bars with every table and 25 products, is 18 pages, made in about 1.3 seconds on a laptop. Ten years in months takes about 1 second.
- **In headless Chrome, under the console's full policy, without a violation: 213 checks:**
  - the menu on every tab, in light and dark, at desktop and phone width;
  - by pointer and keyboard: Escape, a click elsewhere, and tabbing past the choices;
  - each file saved with its name, after asking for its report, file, period and bars.
- **Deliberate breaks, one change at a time: 258 of 258 caught:**
  - the CSV files, 59;
  - the sales PDF, 79;
  - the customers, orders and stock PDFs, 83;
  - the console's menu and the audit sentences, 37.

  The 19 that slipped through at first each have a test now.
- **By hand, by the owner, on 2026-11-29, against the real API:**
  - the smoke test;
  - the menu, by a click elsewhere, Escape and the keyboard;
  - the sales report as a PDF, an Excel file and CSV files, opened in a PDF viewer and in Excel, with ₹ and no customer details;
  - a PDF narrowed to a state;
  - the customers files, with no name or email in them;
  - the orders and stock PDFs and zips;
  - a long period's PDF;
  - each download in the audit log;
  - dark mode and phone width.

## Consequences

- **Every report leaves the console** as a PDF to read, print or send, and as CSV files for other programs. The sales report is an Excel file too. Each copy is in the audit log.
- **A PDF looks the same for everyone,** whatever their browser or printer, as the API makes it with its own fonts.
- **The files are made in memory,** the largest PDF in about a second. Many at once would slow the API. If they do: one at a time, or a lower rate limit on the downloads.
- **One description per table keeps the files in step.** A new column shows in the Excel file, the CSV files and the PDF at once.
- **The sales PDF has no register,** which could run to thousands of pages. The Excel and CSV files have it.
- **A PDF shows Latin letters, accents and ₹.** A name in another script, such as Hindi, needs Poppins's subset for it added to the fonts first.
- **The top customers stay on the page.** No file names a customer.
- **One new package in the API:** `pdfmake` 0.3.15, with `@types/pdfmake` 0.3.4 for development, both pinned exactly. It brings `pdfkit`, which writes the file. No migration.
- **Still to come:** GST invoices, with the CGST, SGST and IGST split, once the company is registered; and profit and loss (open decision 2).

## Alternatives considered

- **pdfkit alone,** without pdfmake: fewer packages, but our own code would place every line, table and page break. pdfmake splits a table across pages with its names repeated, numbers the pages and points to them.
- **A headless Chrome on the server,** printing a page like the console's: a browser of about 150 MB to install and keep patched, slower, and one more thing to secure.
- **CSV files only, with no PDF yet:** section 10.1 asks for PDFs for presentations and audits.
- **The browser printing the page:** each browser and printer would lay it out its own way and cut the charts and tables. The requirements ask for PDFs made by the API.
- **One CSV file per download:** a report has several tables, each with its own columns. A zip keeps them together, with a note on what they are.
- **The register in the PDF:** thousands of pages nobody would print.
- **The top customers in the customers files:** the owner chose to keep their names and emails on the page only (ADR 0048).
