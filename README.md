# BRED — Business Receipt Encoding and Documentation
<p align="center">
  <img width="150" alt="BREDlogo" src="https://github.com/user-attachments/assets/6605d8a4-d106-4553-97f1-017bc0e501ed" />
</p>

## Overview

**BRED (Business Receipt Encoding and Documentation)** is a Java desktop application for organizing business receipts, supplier transactions, project expenses, and construction operations. It provides a centralized workspace for encoding records, reviewing supporting documents, producing reports, coordinating users, and monitoring project activity.

BRED is designed for company-based workflows and provides role-aware screens, shared records, local and cloud-ready data modes, and a customizable desktop interface.

## Key Features

### Dashboard
- **Financial overview** – Track total expenses, monthly spending, receipt counts, project totals, and cost variance.
- **Project overview** – Review project receipt counts and spending summaries.
- **Billing overview** – View gross billings, collections, outstanding balances, overdue billings, and BOQ cost variance.
- **Compliance alerts** – Monitor expiration alerts and project-related compliance issues.

### Receipt Management
- **Create and maintain receipts** – Add, edit, view, and delete business receipts.
- **Detailed receipt records** – Store receipt numbers and dates, supplier details, TIN numbers, purchased items, quantities, unit prices, subtotals, VAT, discounts, additional charges, and grand totals.
- **Paper-style receipt view** – Review complete receipts in a printable-style document layout.
- **Receipt search** – Search by receipt number, TIN, supplier, purchased item, project, or date range.
- **Pagination and sorting** – Navigate large receipt directories and sort the displayed data.
- **Supplier and project association** – Link receipts to the appropriate supplier and project.
- **Attachment management** – Upload, store, view, and open scanned images or PDF attachments.
- **Receipt history** – Review record details, including encoder and modification information.
- **Document import** – Import supported PDF, image, spreadsheet, text, and document files for receipt extraction.
- **Admin review workflow** – Review extracted documents and receipt drafts before approving them into the database.
- **Excel tools** – Import receipt workbooks and create reusable Excel templates.

### Supplier and Project Records
- **Supplier directory** – Maintain supplier business names, TINs, addresses, and contact details.
- **Project directory** – Maintain project names, codes, fund sources, receipt counts, and project spending totals.
- **Linked records** – Associate suppliers and projects with receipts and construction records.

### Construction Management
- **Projects and planning** – Contracts, BOQ items, cost estimates, variation orders, amendments, activities, accomplishments, milestones, schedules, time extensions, project documents, and offline records.
- **Billing and finance** – Billings, billing lines and deductions, retentions, advance recoveries, collections, cash advances, project expenses, payables, payments, royalties, cash movements, P&L records, tax calendar, and withholding records.
- **Procurement and materials** – Purchase requisitions, purchase orders, goods receipts, material stock, stock movements, suppliers, and material tests.
- **Workforce and equipment** – Wage configurations, workers, attendance, labor costs, equipment, usage, allocations, fuel, cost postings, downtime, and maintenance.
- **Safety and quality** – Safety programs, safety records, toolbox meetings, inspections, quality NCRs, corrective actions, project risks, and risk updates.
- **Documents and closeout** – Project locations, closeout records, checklists, punch items, handover documents, licenses, permits, bids, securities, insurance, warranties, and subcontracts.
- **Construction workspace search** – Quickly find construction modules within the management workspace.

### Reports and Exports
- **Grouped transaction reports** – Summarize receipts by project, supplier, or month.
- **Construction reports** – Generate reports for compliance expiration, failed tests, safety records, bids, subcontract balances, equipment, cash advances, tax calendar, progress, milestones, billing, collections, payables, cash flow, procurement, inventory, risks, quality, closeout, and BOQ cost variance.
- **Date-range filtering** – Filter reports using start and end dates.
- **CSV export** – Export receipt records or report data as CSV files.
- **Excel export** – Export receipt data as Excel workbooks.
- **PDF export** – Export construction reports as PDF documents.
- **Report status** – Mark exported reports as Draft, Approved, or Finalized.

### Communication
- **Company chat** – Send and receive messages shared within a company workspace.
- **Private messaging** – Start direct conversations with available teammates.
- **Urgent messages** – Mark messages for high-priority attention.
- **Message search and contact search** – Find conversations and teammates quickly.
- **Automatic message refresh** – Keep recent company and private conversations updated.
- **Broadcast announcements** – Send announcements to selected accounts or companies.
- **Creator message history** – Search cross-company direct, group, and broadcast message history.

### Live Project Map
- **Project markers** – Associate projects with verified geographic locations.
- **Map view** – Review project locations visually.
- **Status filtering** – Filter project markers by active, delayed, at-risk, stopped, or completed status.
- **Location search** – Search for addresses or places and add selected locations to projects.

### Accounts and Administration
- **Role-aware access** – Separate capabilities for Creator, Administrator, and Encoder roles.
- **Registration and approval** – Apply to join or create a company and have account applications reviewed.
- **User management** – Add, edit, activate or deactivate, approve, reject, reset, and remove users.
- **Account status tracking** – Review registration details and pending or approved account states.
- **Company management** – Review company information and company-level activity.
- **Creator tools** – Access cross-company administration and message history where authorized.
- **Activity logs** – Review system and record activity.
- **Bug reporting** – Submit bug reports with descriptions and optional images.
- **Complete workspace navigation** – All roles can access Dashboard, Custom Messages, Ducky, Receipts, Projects, Live Project Map, Construction, Billing & Finance, Royalties, Suppliers, Reports, and Settings. Creator and Administrator roles also have Users and Activity Log; Companies and History are Creator-only.

### Assistant and Import Tools
- **Ducky assistant** – Use an in-app assistant for workspace questions and document support.
- **Chat history** – Create and maintain assistant conversations.
- **Document OCR** – Extract text locally from attached documents.
- **Document review** – Attach PDF, image, spreadsheet, and text documents for processing.
- **Permission-aware tools** – Ducky actions are limited to read-only or explicitly approved operations.

### Settings and Updates
- **Appearance themes** – Switch between light and dark modes and select from available appearance styles.
- **Custom accent colors** – Choose a personal accent color or return to the theme accent.
- **Live theme preview** – Preview appearance settings while configuring them.
- **Password management** – Change the signed-in account password.
- **Data migration tools** – Move existing local data or Excel receipt records into a shared company database.
- **Update checking** – Check for application updates and receive update progress.
- **Automatic update preferences** – Choose manual confirmation or automatic update behavior.

### Storage and Reliability
- **Flexible data storage** – Use local or shared cloud-backed storage depending on configuration.
- **Encrypted offline queue support** – Queue and synchronize supported operations when network access is unavailable.
- **Desktop attachment storage** – Manage receipt images and document attachments.
- **Refreshable views** – Reload live directory, dashboard, reports, and administrative data.
- **Recent update notifications** – Check application releases and version information.

## Receipt Information

Each encoded receipt can contain the following information:

| Category | Information |
|---|---|
| Receipt Details | Receipt Number, Receipt Date, Receipt Type |
| Supplier Details | Business Name, TIN, Address, Contact Number |
| Purchase Details | Item Description, Quantity, Unit Price, Subtotal |
| Financial Details | VAT, Discounts, Additional Charges, Grand Total |
| Project Details | Project Name, Project Code, Fund Source |
| Attachments | Original Receipt Image or PDF |
| Record Details | Encoded By, Date Created, Last Modified |

## Main Objective

The primary objective of BRED is to provide an organized, secure, and accessible digital recordkeeping system for official business receipts and supplier transactions.

Instead of relying on manually organized physical receipts and documents, the application allows users to encode, store, retrieve, and monitor transaction records through a centralized desktop platform.

BRED aims to improve receipt documentation, supplier record management, project expense monitoring, transaction tracking, and financial record accessibility while maintaining organized and accountable digital records.

## Technology

- **Programming Language:** Java
- **Application Type:** Desktop Application
- **User Interface:** Java Swing
- **UI Theme Library:** FlatLaf
- **Database Storage:** Local Database / Supabase
- **File Management:** Receipt Images and PDF Attachments

  ## Installation
## [⬇ Download BRED for Windows](https://github.com/Clarkisbred/BRED-Business-Receipt-Encoding-and-Documentation-System-System/releases/latest)
## [⬇ Download BRED for Android (APK)](https://github.com/Clarkisbred/BRED-Business-Receipt-Encoding-and-Documentation-System-System/releases/tag/APK-v1.0.0)
---

**BRED — Business Receipt Encoding and Documentation**

*A centralized solution for business receipts, supplier transactions, and organized financial documentation.*

## Acknowledgments & Project Inspiration

BRED (Business Receipt Encoding and Documentation System) was developed with inspiration from an earlier Object-Oriented Programming (OOP) project defense: **GERMS – Gudo Emergency Response Management System**, a group project envisioned as a prototype emergency response management platform for potential use in organizations such as the Red Cross.

The original GERMS project was developed by:

- **R-yn06**
- **yeahnash**
- **glyziell**
- **erichreq**
- **BreDuck**

You can explore the original GERMS project here:

[GERMS – Emergency Response Management System](https://github.com/R-yn06/GERMS-ERS)

The original project served as a backdrop and source of inspiration for the development of BRED. Its concepts, project experience, and the work behind GERMS helped inspire the direction of this new system.

Special thanks to my friends and former groupmates for their contributions to the original project and for being part of the experience that inspired BRED. Their work deserves recognition, and this acknowledgment is dedicated to giving credit where it is due during the defense for OOP.

### Disclaimer

GERMS was an unofficial academic prototype and was not affiliated with, endorsed by, operated by, or officially connected to the Philippine Red Cross, the International Red Cross and Red Crescent Movement, or any of their associated organizations.

Likewise, BRED is an independent project. It is not an official continuation, product, or representation of GERMS or the Red Cross. The reference to GERMS is solely to acknowledge its role as an inspiration and the academic work of the people behind it.
