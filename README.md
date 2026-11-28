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

Open **Label Template → Label Designer**. The canvas is a true preview: pick a real document in **Preview with a document...** and every object shows that document's values, with real barcodes.

- **Content** is text mixed with fields: `Qty: {qty} {uom}`. Use **Insert Field** (searchable) instead of typing names.
- **Linked documents**: open a Link field in the picker (›) to use its fields, e.g. `{customer.tax_id}`, `{item_code.barcode}` (up to 3 links deep).
- **Formats**: `{posting_date|date:dd-MM-yyyy}`, `{qty|number:0}`, `{grand_total|currency}`, `{item_name|upper}`, `{address_display|line:1}`, `{x|trim:20}`; filters can be chained.
- **Label values**: `{label_no}`, `{label_count}` (e.g. `Carton {label_no} of {label_count}`), `{label_id}`, `{today}`, `{now}`, `{user}`.
- **Text**: height in mm, alignment, wrap onto several lines with a line limit, shrink to fit, white on black. HTML in address fields is cleaned automatically.
- **Do not print when empty** on any text or code object.
- **Layout**: shift-click to select several, drag together, align / space evenly, arrow keys nudge (0.5 mm; Shift 5 mm; Alt 0.1 mm), snap guides to other objects and the label centre, Ctrl+D duplicates, bring to front / send to back, lock.
- **Images**: upload a logo from the object's properties.
- **True to scale**: positions and sizes on screen match the printed label. Text is drawn as wide as the printer's built-in font prints it, lines are spaced as the printer spaces them, and rotated objects sit where the printer puts them. The zoom figure is the size on screen compared with the real label; **1:1** shows actual size.
- **Printer Code** shows the exact ZPL / TSPL; **Test Print** prints the current design (saved or not) with the sample document, without creating a Print Job.

Templates made before Content existed keep working unchanged.

## Label quantity, batch printing and auto-print

**Label Quantity** on the template decides how many labels a document produces:

| Rule | Result |
|---|---|
| Automatic | One per serial number when the row has serials, otherwise one per row; one per document for a document-level label |
| One per Document | Always one |
| One per Row | One per child row, even when the row has serial numbers |
| One per Unit of Quantity | Serial numbers when present, otherwise the row quantity rounded up |
| From a Field | The number in **Quantity Field** on the row or document (e.g. number of packages) |

On the **Print Label** page rows without serial numbers show an editable number of labels, pre-filled from the rule.

**Batch printing**: in any list view whose DocType has an Active template, tick documents and choose **Actions → Print Labels**. Each document prints what its rule yields; labels already printed are skipped unless you tick *Print again*. PDF output is one file for the whole batch.

**Print Automatically on Submit** (template): a network printer is printed by the server from any device; a Zebra Browser Print printer prints from the browser of the user who submits (the document's form must have been opened once in that browser session for the template to be known).

## Starter templates and stock sizes

**Label Template list → New from Starter** (also on the home page) creates a Draft template from: shipping label, serial number label, item label, batch label with expiry, or pallet label. Fields that do not exist on your site are left out and listed. **Use a Stock Size** on the template sets common label sizes.

## Conditions

- **Print only when** on any object, and **Use This Template Only When** on a template (so two templates can serve different cases of one DocType).
- Syntax: `is_return` (has a value), `!batch_no` (empty), `company = Acme Ltd`, `!=`, `>`, `<`, `>=`, `<=`, `shipping_rule in Air, Express`, `not in`, `item_name contains FRAGILE`, linked fields (`customer.territory = Export`), several joined with `and`.
- A condition that cannot be understood counts as true, so a typo never silently removes something.

## Item tables

The **Item Table** object lists the rows of a child table (e.g. a packing list on a shipping label). Columns are one per line: `Heading | Content | Width mm | Align`, for example:

```
Item | {item_code} | 30
Description | {item_name} |
Qty | {qty|number:0} | 14 | Right
```

Rows that do not fit the box are replaced by a "+ N more" line.

## Approval and versions

- Statuses: **Draft → Pending Approval → Active** (and Archived). Only a **Label Printing Administrator** or System Manager can make a template Active, or change the layout of one that is already Active.
- Every saved layout change is kept (**Version History** on the template) and any version can be restored.
- A Print Job renders with the template version it was created with, so resuming or reprinting never silently uses a newer layout.

## Printer rules

**Label Printer Rule** chooses the printer for a new print by user, warehouse, document type and/or template (lowest priority number first; blank means any). With no matching rule the template's own printer is used. Reprints go back to the original printer.

## Multi-column rolls and sheets

Set these under **Physical Label / Media** on the template (or pick a preset with **Use a Stock Size**):

- **Multi-column roll** - Media = Roll, **Labels Across** = 2, 3, ... and **Gap Between Columns**. Label Width is one label; the designer still shows one label. When printing, each physical row (N labels side by side) is sent to the printer as one format, a short last row leaves the rest blank, and the whole row must fit the printer's maximum print width. Works for Zebra (ZPL), TSC (TSPL), network printing and PDF.
- **A4 / Letter / custom sheet** - Media = A4 Sheet (etc.), **Labels Across**, **Rows per Sheet**, the sheet's left and top margins and the gaps. Sheets print as **PDF only**; when printing you can choose the **start position** to use up a partly used sheet. In the print dialog use 100% / Actual size with no "fit to page".

Sheet margins differ between brands, so the presets are starting points: print one page on plain paper, hold it against a label sheet, and adjust the margins and gaps.

## How the app's scripts reach the browser

All DocTypes in this app are standard (not "custom") DocTypes. That matters: Frappe ignores a custom DocType's form script, list script and Python controller, which is why earlier versions loaded everything through global `/assets` files that browsers cache for a long time.

- **Forms and list views** (Label Template, Manage Printer, Label Print Job, ...) get their script from the file next to the DocType (`doctype/<name>/<name>.js`, `<name>_list.js`), which Frappe serves with the DocType itself.
- **Pages** (Label Printing home, Print Labels) carry their script in `page/<name>/<name>.js`.
- Both embed the shared scripts in `public/js` from source, so nothing depends on cached `/assets` copies. After an update, `bench migrate` (or `clear-cache`) is what delivers the new scripts.
- Only three small scripts are loaded on every desk page, to add the **Labels** buttons on other DocTypes' forms and list views; their URLs change whenever the files change.

## Navigation (Frappe v16)

The app ships a **Sidebar** (`label_printing/sidebar/`): Home, Print Labels, then Setup (Label Templates, Printers, Printer Rules) and History (Print Jobs, Print Log). It also ships a **Dock** entry and a desktop icon, and is listed on the apps screen through `add_to_apps_screen`.

## Several printers, each with its own label roll

A workstation can have several label printers, of the same model or not, each loaded with a different roll.

- On each **Manage Printer**, record **Labels Loaded in This Printer** (width and height in mm). Leave it blank for a printer that takes any size.
- When printing, the **printer chooser** lists every enabled printer with its loaded size, and preselects one whose roll matches the label. A printer with the wrong roll is marked **WRONG SIZE**.
- A label is never sent to a printer recorded with a different size. If you have just changed the roll, the warning offers **I loaded ... labels**, which updates the printer's record (operators can do this).
- Batch printing, auto-print and Print by Serial Number pick a matching printer by themselves, and stop with a clear message if none matches.
- **Two printers of the same model on one computer** report the same name to Zebra Browser Print. **Diagnostics → Discover Printers** then lists them with their unique IDs; choose one per Manage Printer record and use Test Print to see which is which.

## Printer settings: who decides darkness, speed and media

Each **Manage Printer** has **Darkness, Speed and Media Settings**:

- **Printer's own settings** (default, recommended) - the printer keeps the darkness, speed, media sensing and print method set on the printer itself (front panel, Zebra Setup Utilities, driver, calibration). ERPNext sends only the label size and layout.
- **ERPNext settings** - every label also carries Darkness and Print Speed from Manage Printer, and Media Type and Print Method from the Label Template, overriding the printer.

Troubleshooting a thermal printer:

| Symptom | Likely cause | What to do |
|---|---|---|
| Labels come out blank or very faint | Darkness too low, or the print method does not match the stock (thermal-transfer labels need a ribbon; direct-thermal labels do not) | Diagnostics → Print Printer Settings to see what the printer is using. With ERPNext settings, raise Darkness in steps of 2 and check Print Method on the template. |
| One print feeds several labels | The template's Label Height is longer than the physical label, or the printer has not measured the roll | Make Label Width / Height on the template match one physical label exactly, then Diagnostics → Calibrate Labels. |
| Print is shifted | Label home / offsets | Adjust Label Home and the offsets on Manage Printer. |

## Printers and languages

| Printer | Printer Language | Connection |
|---|---|---|
| Zebra | ZPL | Zebra Browser Print (USB / network from the workstation) or Network - Direct from Server |
| TSC | TSPL | Network - Direct from Server |
| Honeywell | ZPL, with the printer set to ZPL emulation (ZSim) | Network - Direct from Server |

**Network - Direct from Server** sends labels from the ERPNext server straight to the printer's IP address and port (9100 by default); nothing is installed on the workstation. The server must be able to reach the printer: a cloud-hosted site cannot see a printer on an office network without a VPN or port forward.

TSPL output does not print images yet. Native Honeywell languages (Fingerprint / DP, IPL) are not implemented.

Barcode previews are drawn in the browser by the bundled open-source library bwip-js 4.5.1 (MIT, `public/js/lib`); no label data is sent to any outside service.

## Print buttons on any DocType

To add labels to a new DocType (e.g. Delivery Note for shipping labels), no code is needed:

1. Create a **Label Template**, set **Parent ERPNext DocType**, optionally a **Label Data / Child DocType** (leave blank for a document-level label), design it, set a **Print Button Label** (e.g. "Print Shipping Label"), and set Status to Active.
2. Open that DocType's form — the button appears automatically under a **Labels** group.

A row/serial template opens the Print Label tool for that document, and a document-level template asks how many labels to print (useful for multi-carton shipments, printing `{doc name}-1`, `{doc name}-2`, ... as separate label identities).

A label can be printed again at any time, with no reason or approval; every print is recorded in **Label Print Log** (labels printed before are flagged *Printed Before*). The **Print Label** tool's *Print by Serial Number* tab prints a serial with the label it was printed with before, or with an Active template made for the **Serial No** DocType.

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

After updating, hard-refresh the browser (Ctrl+Shift+R) so the new JavaScript is loaded. `clear-cache`, `build` and `restart` must all run even if `migrate` stops on another app's error: without them the site keeps serving the old scripts and settings, and the app's pages say so.

No Workspace record is created any more; an old one is removed during migrate.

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
