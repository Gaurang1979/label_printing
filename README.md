# ERPNext Label Printing

ERPNext v16 custom app for direct Zebra ZPL-II label printing from ERPNext documents.

## Design principles

- One printer master: **Manage Printer**. No separate Printer Model or User Printer Preference documents.
- DPI, media, print speed, darkness and printer offsets are configured in Manage Printer. Manage Printer's **Maximum Printable Width** is a capability ceiling only.
- Each **Label Template** defines its own physical Label Width / Label Height, since one printer is commonly loaded with different label stock for different jobs (e.g. a small serial-number label vs. a larger shipping label) — templates are validated against the printer's maximum width, not forced to a single printer-wide size.
- ERPNext parent fields and child-table item fields are discovered automatically.
- **Print buttons are fully generic and data-driven.** Any DocType gets a "Print Labels" group automatically the moment it has an Active Label Template — no custom JS or hooks.py changes needed per DocType. A single DocType can carry several active templates at once (e.g. "Print Shipping Label" + "Print Serial Number Label" on the same Delivery Note), each with its own button name set on the template (**Print Button Label**).
- A template with a **Label Data / Child DocType** set prints per row/serial (gathered from the parent form, with a selection dialog); a template with it left blank prints one label per document (asking how many copies for multi-carton/pallet cases).
- Every DocType with active templates, plus **Serial No**, gets a generic **Reprint / Damaged Label** button that looks up the exact template, version and printer originally used and reprints against a required reason.
- Zebra Browser Print is used for workstation USB/network printing; PDF is not the normal print path.

## Core documents

- Manage Printer
- Label Template
- Label Template Object
- Label Print Job
- Label Print Job Item
- Label Print Log

## Zebra ZD230 starter configuration

When Printer Model is set to `Zebra ZD230`, the app pre-populates common starting values:

- 203 DPI
- Browser Print - USB
- Gap / Notch media
- Direct Thermal
- 4 IPS
- Darkness 10
- Code page 0 (USA1, safe single-byte ASCII default; see Manage Printer's Code Page field for other options)
- Home/offset values 0

The physical label width and height are deliberately entered by the user because they depend on the actual label stock. Zebra documents a 104 mm maximum print width for the 203 DPI ZD230 and the ZD200-series guide documents 4 IPS and darkness 10 as defaults. Always qualify the actual media and calibrate before production use.

## Label Designer

Open **Label Template → Design → Open Designer**.

The designer provides a clean two-column workspace with:

- live label preview
- ERPNext parent field selection
- ERPNext child/item field selection
- Text, DataMatrix, QR Code, Image, Line and Rectangle
- X/Y/width/height in mm
- rotation and font size
- layer order
- immediate preview while editing
- layout validation

For Purchase Receipt, select `Purchase Receipt` and child table `items`. The designer then exposes fields from the Purchase Receipt and Purchase Receipt Item DocTypes.

## Print buttons on any DocType

To add labels to a new DocType (e.g. Delivery Note for shipping labels), no code is needed:

1. Create a **Label Template**, set **Parent ERPNext DocType**, optionally a **Label Data / Child DocType** (leave blank for a document-level label), design it, set a **Print Button Label** (e.g. "Print Shipping Label"), and set Status to Active.
2. Open that DocType's form — the button appears automatically under a **Labels** group.

A row/serial template opens the Print Label tool for that document, and a document-level template asks how many labels to print (useful for multi-carton shipments, printing `{doc name}-1`, `{doc name}-2`, ... as separate label identities).

Reprints are done from the same dialog (tick **This is a reprint** and give a reason) or from the **Print Label** tool's *Print by Serial Number* tab, and are recorded in **Label Print Log**.

## Installation / update

```bash
cd ~/frappe-bench/apps/label_printing
git pull origin main

cd ~/frappe-bench
bench setup requirements          # installs python-barcode / qrcode (needed for PDF output)
bench --site erp.sundaramtech.com migrate
bench --site erp.sundaramtech.com clear-cache
bench build --app label_printing
bench restart
```

After updating, hard-refresh the browser (Ctrl+Shift+R) so the new JavaScript is loaded.

## Home page

**Label Printing** on the Apps screen / app switcher opens the home page (`/desk/label-printing-home`): Zebra Browser Print status for this workstation, labels printed today, pending labels, unfinished jobs with a **Resume** button, a 14-day chart, recent jobs and shortcuts to Print Labels, Templates, Printers and the Print Log.

## Printing: Zebra or PDF

Every print action offers two outputs:

- **Zebra printer (Zebra Browser Print)** - ZPL is sent from the browser to the Zebra Browser Print application on the workstation.
- **PDF (any normal printer)** - one page per label at the exact label size. DataMatrix, PDF417 and Aztec objects are Zebra-only.

### Zebra Browser Print checklist

Zebra Browser Print must be installed and running on the workstation that has access to the Zebra printer. The ERPNext server does not need access to the printer. The app talks to the Browser Print service directly (`http://127.0.0.1:9100` / `https://127.0.0.1:9101`); Zebra's JavaScript SDK is not required.

1. Install and start **Zebra Browser Print** on the workstation and add the printer in it.
2. Because the ERP site is served over https: open `https://127.0.0.1:9101/ssl_support` once in the browser and accept the certificate. If the browser asks whether the site may access devices on the local network, allow it.
3. Open **Manage Printer -> Diagnostics -> Discover Printers** and choose the printer (this saves its exact Browser Print name), then **Diagnostics -> Test Print**. A test label proves the whole chain independent of any template.
4. The **Print Label** page shows whether Browser Print is reachable next to the *Print to* selector.

## Shipping labels from Delivery Note

1. Create a **Label Template**: Parent ERPNext DocType = `Delivery Note`, leave **Label Data / Child DocType** blank (one label per document), set the label size, **Print Button Label** = `Print Shipping Label`, design it, set Status = **Active**.
2. Open any saved Delivery Note: **Labels -> Print Shipping Label**. Enter the number of labels (cartons) and choose Zebra or PDF.

The same works for any DocType. A template with a child DocType (per item / per serial) opens the Print Label tool with the document already selected.
