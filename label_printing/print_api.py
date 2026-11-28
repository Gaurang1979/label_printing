import os
import frappe
from frappe import _
from frappe.utils import cint, flt
from . import tspl
from .layout import LabelContext, as_template, media_layout, offset_elements, resolve_template
from .zpl import label_start, label_end, text, barcode, datamatrix, qr, pdf417, aztec, line, rectangle, graphic

SERVER_CONNECTION = 'Network - Direct from Server'


def _value(parent, row, fieldname, serial_no=None):
    """Kept for callers outside this module; labels resolve through layout.LabelContext."""
    return LabelContext(parent, row, serial_no).value(fieldname, raw_output=True) if fieldname else ''


def file_path_from_url(image_url):
    """Filesystem path of an attached file. /files/x.png lives in
    <site>/public/files and /private/files/x.png in <site>/private/files --
    get_site_path('files/x.png') (what this used to do) points at neither,
    so images silently never printed."""
    url = (image_url or '').split('?')[0].lstrip('/')
    if not url or '..' in url.split('/'):
        return None
    if url.startswith('private/files/'):
        path = frappe.get_site_path(*url.split('/'))
    elif url.startswith('files/'):
        path = frappe.get_site_path('public', *url.split('/'))
    else:
        return None
    return path if os.path.exists(path) else None


def _image_zpl(image_url, x, y, width_mm, height_mm, dpi):
    if not image_url:
        return ''
    try:
        from PIL import Image
        path = file_path_from_url(image_url)
        if not path:
            return ''
        image = Image.open(path).convert('L')
        target_w = max(1, int(float(width_mm or 20) * dpi / 25.4))
        target_h = max(1, int(float(height_mm or 20) * dpi / 25.4))
        image.thumbnail((target_w, target_h), Image.Resampling.LANCZOS)
        canvas = Image.new('L', (target_w, target_h), 255)
        canvas.paste(image, ((target_w-image.width)//2, (target_h-image.height)//2))
        threshold = canvas.point(lambda p: 0 if p < 180 else 255)
        pixels = threshold.load(); bpr=(target_w+7)//8; raw=bytearray()
        for yy in range(target_h):
            for bx in range(bpr):
                value=0
                for bit in range(8):
                    xx=bx*8+bit
                    if xx<target_w and pixels[xx,yy]==0: value |= 1 << (7-bit)
                raw.append(value)
        return graphic(x,y,target_w,target_h,raw.hex().upper(),bpr,dpi)
    except Exception:
        frappe.log_error(frappe.get_traceback(),'Label image rendering failed')
        return ''


def render_zpl(template, elements, printer_doc):
    dpi = cint(printer_doc.dpi) or 203
    zpl = [label_start(template.label_width_mm, template.label_height_mm, dpi, printer_doc,
                       media_type=template.get('media_type'), print_method=template.get('print_method'))]
    for el in elements:
        kind, x, y, rotation = el['type'], el['x'], el['y'], el['rotation']
        if kind == 'Text':
            zpl.append(text(x, y, el['text'], el['font'], '0', rotation, el['align'], dpi,
                            width_mm=el['w'], box_height_mm=el['h'], wrap=el['wrap'], max_lines=el['max_lines'], inverse=el['inverse']))
        elif kind == 'DataMatrix':
            zpl.append(datamatrix(x, y, el['value'], el['w'] or 10, rotation, el['scale'] or 5, dpi))
        elif kind == 'QR Code':
            zpl.append(qr(x, y, el['value'], el['w'] or 10, rotation, el['scale'] or 4, dpi))
        elif kind == 'Barcode':
            zpl.append(barcode(x, y, el['value'], el['barcode_type'], el['h'] or 12, rotation, el['show_text'], dpi))
        elif kind == 'PDF417':
            zpl.append(pdf417(x, y, el['value'], el['w'] or 10, el['h'] or 18, rotation, dpi))
        elif kind == 'Aztec':
            zpl.append(aztec(x, y, el['value'], rotation, el['scale'] or 3, dpi))
        elif kind == 'Image':
            zpl.append(_image_zpl(el['image_url'], x, y, el['w'], el['h'], dpi))
        elif kind == 'Line':
            zpl.append(line(x, y, el['w'] or 1, el['h'] or 0, max(1, round(el['thickness'] * dpi / 203)), dpi))
        elif kind == 'Rectangle':
            zpl.append(rectangle(x, y, el['w'] or 1, el['h'] or 1, max(1, round(el['thickness'] * dpi / 203)), dpi))
    zpl.append(label_end())
    return ''.join(zpl)


def render_elements(template, elements, printer_doc):
    """Printer-language output for already-resolved elements. ZPL covers
    Zebra and printers running a ZPL emulation (e.g. Honeywell ZSim);
    TSPL covers TSC."""
    if (printer_doc.get('printer_language') or 'ZPL') == 'TSPL':
        return tspl.render(template, elements, printer_doc)
    return render_zpl(template, elements, printer_doc)


def render_label(template, parent, row=None, serial_no=None, printer=None, label_no=1, label_count=1, for_print=False):
    """for_print: a real label rather than a preview."""
    printer_doc = frappe.get_doc('Manage Printer', printer or template.printer)
    ctx = LabelContext(parent, row, serial_no, label_no, label_count, allocate=for_print)
    return render_elements(template, resolve_template(template, ctx, strict=for_print), printer_doc)


def render_label_row(template, parent, labels, printer=None, label_count=1):
    """One physical row of a roll: up to `cols` labels side by side, sent
    to the printer as a single format. labels: [(child_row, serial_no,
    label_no), ...]; a short last row simply leaves the rest blank."""
    media = media_layout(template)
    if media.kind == 'sheet':
        frappe.throw(_('Template {0} is laid out on sheets for a normal printer. Print it as PDF.').format(template.get('name') or ''))
    printer_doc = frappe.get_doc('Manage Printer', printer or template.printer)
    elements = []
    for position, (child_row, serial_no, label_no) in enumerate(labels[:media.cols]):
        ctx = LabelContext(parent, child_row, serial_no, label_no, label_count, allocate=True)
        elements.extend(offset_elements(resolve_template(template, ctx, strict=True), position * (media.w + media.hgap)))
    row_template = frappe._dict(
        label_width_mm=media.page_w, label_height_mm=media.h,
        media_type=template.get('media_type'), print_method=template.get('print_method'), vertical_gap_mm=template.get('vertical_gap_mm'),
    )
    return render_elements(row_template, elements, printer_doc)


def _job_child_row(template, source, item):
    if template.get('source_child_table') and item.child_row_idx:
        return next((r for r in (source.get(template.get('source_child_table')) or []) if int(r.idx) == int(item.child_row_idx)), None)
    return None


def _sample_source(template, source_doctype=None, source_name=None, child_row_idx=None, serial_no=None):
    """(parent, row, serial_no) for a preview. With no document the label
    is resolved in sample mode (placeholders shown as themselves)."""
    if not source_name:
        return None, None, None
    parent = frappe.get_doc(source_doctype or template.source_doctype, source_name)
    parent.check_permission('read')
    row = None
    table = template.get('source_child_table')
    if table:
        rows = parent.get(table) or []
        if child_row_idx:
            row = next((r for r in rows if int(r.idx) == int(child_row_idx)), None)
        row = row or (rows[0] if rows else None)
        if row is not None and not serial_no:
            legacy = [p.strip() for p in str(row.get('serial_no') or '').replace(',', '\n').split('\n') if p.strip()]
            serial_no = legacy[0] if legacy else f'{parent.name}-{row.idx}'
    return parent, row, serial_no or parent.name


def _load_template(template):
    """A saved template by name, or the designer's unsaved form doc as JSON."""
    frappe.has_permission('Label Template', 'read', throw=True)
    if isinstance(template, str) and not template.lstrip().startswith('{'):
        return as_template(frappe.get_doc('Label Template', template))
    return as_template(template)


@frappe.whitelist()
def preview_layout(template, source_doctype=None, source_name=None, child_row_idx=None, serial_no=None, label_no=1, label_count=1):
    """Resolved elements for an on-screen preview (designer canvas, Print
    Label page). Values come from the real document when one is given; the
    browser draws them, including the barcodes."""
    tpl = _load_template(template)
    parent, row, serial = _sample_source(tpl, source_doctype, source_name, child_row_idx, serial_no)
    ctx = LabelContext(parent, row, serial, label_no, label_count)
    return {
        'width': flt(tpl.label_width_mm), 'height': flt(tpl.label_height_mm),
        'elements': resolve_template(tpl, ctx), 'sample': ctx.sample,
    }


@frappe.whitelist()
def render_template_code(template, source_doctype=None, source_name=None, child_row_idx=None, serial_no=None, printer=None, send=0):
    """Printer-language output (ZPL / TSPL) for a template -- saved or not --
    against a sample document. Used by the designer's Test Print and code
    preview; creates no Print Job and no log."""
    tpl = _load_template(template)
    printer_name = printer or tpl.get('printer')
    if not printer_name:
        frappe.throw(_('Select a printer on the template first.'))
    parent, row, serial = _sample_source(tpl, source_doctype, source_name, child_row_idx, serial_no)
    printer_doc = frappe.get_doc('Manage Printer', printer_name)
    code = render_elements(tpl, resolve_template(tpl, LabelContext(parent, row, serial)), printer_doc)
    sent = False
    if cint(send) and printer_doc.get('connection_type') == SERVER_CONNECTION:
        # Network printers are driven from the server; browser-connected
        # ones get the code back and the workstation sends it.
        send_to_network_printer(printer_doc, code)
        sent = True
    return {'code': code, 'printer': printer_doc.as_dict(), 'language': printer_doc.get('printer_language') or 'ZPL', 'sent': sent}


@frappe.whitelist()
def preview_label(source_doctype,source_name,template,serial_no=None,child_table=None,child_row_idx=None,printer=None):
    parent=frappe.get_doc(source_doctype,source_name); template_doc=frappe.get_doc('Label Template',template)
    if template_doc.status!='Active': frappe.throw(_('Only an Active template can be previewed.'))
    row=None
    if child_table and child_row_idx: row=next((r for r in (parent.get(child_table) or []) if int(r.idx)==int(child_row_idx)),None)
    return {'zpl':render_label(template_doc,parent,row,serial_no,printer or template_doc.printer)}


def _validate_serials_against_source(template_doc, source_doctype, source_name, child_row_idx, serials):
    """Guard against printing a bogus identity onto a physical label.

    If the template is bound to a child table and that row genuinely carries
    serial numbers (via a Serial and Batch Bundle or the legacy serial_no
    text field), then anything submitted for printing must be one of those
    serials. This exists because a client-side fallback once passed the
    child row's internal random hash (row.name) through as if it were a
    serial number -- a mistake that is invisible until it is physically
    printed on a label and stored in the print log."""
    if not template_doc.source_child_table or not child_row_idx:
        return
    if (template_doc.get('quantity_rule') or 'Automatic') == 'One per Row':
        return  # this template deliberately prints one label per row, not per serial
    try:
        source = frappe.get_doc(source_doctype, source_name)
        row = next((r for r in (source.get(template_doc.source_child_table) or []) if int(r.idx) == int(child_row_idx)), None)
        if not row:
            return
        known = set()
        bundle = row.get('serial_and_batch_bundle')
        if bundle:
            bundle_doc = frappe.get_doc('Serial and Batch Bundle', bundle)
            for entry in (bundle_doc.get('entries') or []):
                if entry.get('serial_no'):
                    known.add(entry.get('serial_no'))
        legacy = row.get('serial_no')
        if legacy:
            for part in str(legacy).replace(',', '\n').split('\n'):
                part = part.strip()
                if part:
                    known.add(part)
        if not known:
            return
        unknown = [s for s in serials if s not in known]
        if unknown:
            frappe.throw(_('These are not valid serial numbers on this document: {0}').format(', '.join(unknown[:10])))
    except frappe.ValidationError:
        raise
    except Exception:
        # Never block a legitimate print because this cross-check itself failed.
        frappe.log_error(frappe.get_traceback(), 'Label Printing: serial validation check failed')


def create_job(template_doc, source_doctype, source_name, printer, serials, child_row_idx=None, reprint=False, reprint_reason=None):
    """Create + submit one Label Print Job. Internal: callers validate."""
    media = media_layout(template_doc)
    max_width = flt(frappe.db.get_value('Manage Printer', printer, 'maximum_print_width_mm') or 0)
    if media.kind == 'roll' and max_width and media.page_w > max_width + 0.01:
        frappe.throw(_('The label row is {0} mm wide ({1} across), wider than printer {2} can print ({3} mm).').format(round(media.page_w, 1), media.cols, printer, max_width))
    if not reprint:
        # informational only: was any of these labels printed before for this document?
        reprint = bool(frappe.db.exists('Label Print Log', {
            'source_doctype': source_doctype, 'source_name': source_name, 'template': template_doc.name, 'serial_no': ['in', list(serials)],
        }))
    job = frappe.get_doc({
        'doctype': 'Label Print Job', 'source_doctype': source_doctype, 'source_name': source_name,
        'template': template_doc.name, 'template_version': template_doc.version, 'printer': printer,
        'reprint': int(bool(reprint)), 'reprint_reason': reprint_reason,
    })
    for serial in serials:
        job.append('items', {'serial_no': serial, 'status': 'Pending', 'child_row_idx': child_row_idx or 0})
    job.flags.ignore_permissions = True
    job.insert(ignore_permissions=True)
    job.submit()
    return job.name


@frappe.whitelist()
def create_print_job(source_doctype,source_name,template,printer=None,serials=None,child_table=None,child_row_idx=None,reprint=False,reprint_reason=None,allow_size_mismatch=0):
    if isinstance(serials,str): serials=frappe.parse_json(serials)
    if not serials: frappe.throw(_('Select at least one serial number.'))
    # Printing a label again needs no reason or approval: `reprint` is kept only
    # as a flag in the job / log (set automatically in create_job).
    reprint=cint(reprint) if not isinstance(reprint,bool) else reprint
    template_doc=frappe.get_doc('Label Template',template)
    if template_doc.status!='Active': frappe.throw(_('Only an Active template can be printed.'))
    _validate_serials_against_source(template_doc,source_doctype,source_name,child_row_idx,serials)
    from .governance import ensure_printer_fits, pick_printer
    # The printer the operator chose is used as chosen. With none given, the
    # Label Printer Rules and the loaded label sizes decide.
    if not printer:
        printer=pick_printer(template_doc,source_doctype,source_name)
    if not printer: frappe.throw(_('No printer is set for this label.'))
    printer_doc=frappe.get_doc('Manage Printer',printer)
    if not printer_doc.enabled: frappe.throw(_('Printer {0} is disabled.').format(printer))
    ensure_printer_fits(printer_doc,template_doc,allow_mismatch=bool(cint(allow_size_mismatch)))
    return create_job(template_doc,source_doctype,source_name,printer,serials,child_row_idx,reprint,reprint_reason)


def _job_row(job_doc, serial_no, row_name=None):
    """The job item being printed. Matched by the row's own name when the
    client sends it (exact, even if one job carries the same label identity
    twice), otherwise by serial number."""
    row = None
    if row_name:
        row = next((r for r in job_doc.items if r.name == row_name), None)
    if not row:
        row = next((r for r in job_doc.items if r.serial_no == serial_no), None)
    if not row:
        frappe.throw(_('Serial {0} is not part of this print job.').format(serial_no))
    return row


def _save_job_progress(job_doc):
    """Print Jobs are submitted documents, and Frappe refuses to change any
    field of a submitted document unless it is marked Allow on Submit
    ("Not allowed to change Status after submission"). Progress fields
    (status / attempts / printed_on / error) are the whole point of a
    job, so they are saved with that check explicitly bypassed -- this
    keeps printing working even on a site whose DocType definitions have
    not been re-migrated yet."""
    job_doc.flags.ignore_validate_update_after_submit = True
    job_doc.flags.ignore_permissions = True
    job_doc.save(ignore_permissions=True)


@frappe.whitelist()
def get_job_media(job):
    """How this job's labels sit on the media: `ups` labels per printed
    row on a roll, or a sheet layout that only prints as PDF."""
    from .governance import template_for_job

    job_doc = frappe.get_doc('Label Print Job', job)
    media = media_layout(template_for_job(job_doc))
    return {'kind': media.kind, 'ups': media.cols if media.kind == 'roll' else 1, 'cols': media.cols, 'rows': media.rows, 'per_page': media.cols * media.rows}


@frappe.whitelist()
def get_label_zpl(job, serial_no=None, row_name=None, row_names=None):
    """Printer code for one label -- or, with row_names (a JSON list of job
    item names), for one row of a multi-column roll."""
    from .governance import template_for_job

    job_doc = frappe.get_doc('Label Print Job', job)
    template = template_for_job(job_doc)
    source = frappe.get_doc(job_doc.source_doctype, job_doc.source_name)
    if row_names:
        names = frappe.parse_json(row_names) if isinstance(row_names, str) else row_names
        items = [_job_row(job_doc, None, name) for name in names]
    else:
        items = [_job_row(job_doc, serial_no, row_name)]
    labels = [(_job_child_row(template, source, item), item.serial_no, job_doc.items.index(item) + 1) for item in items]
    return render_label_row(template, source, labels, job_doc.printer, label_count=len(job_doc.items))


@frappe.whitelist()
def mark_printed(job,serial_no,row_name=None):
    job_doc=frappe.get_doc('Label Print Job',job); row=_job_row(job_doc,serial_no,row_name)
    return _mark_printed(job_doc,row)


def _mark_printed(job_doc,row):
    job=job_doc.name; serial_no=row.serial_no
    row.status='Printed'; row.attempts=(row.attempts or 0)+1; row.printed_on=frappe.utils.now_datetime(); row.error_message=''; _save_job_progress(job_doc)
    frappe.get_doc({'doctype':'Label Print Log','print_job':job,'source_doctype':job_doc.source_doctype,'source_name':job_doc.source_name,'serial_no':serial_no,'template':job_doc.template,'template_version':job_doc.template_version,'printer':job_doc.printer,'user':frappe.session.user,'printed_on':frappe.utils.now_datetime(),'is_reprint':job_doc.reprint,'reprint_reason':job_doc.reprint_reason}).insert(ignore_permissions=True); _refresh_job_status(job_doc); return True


@frappe.whitelist()
def mark_failed(job,serial_no,error_message=None,row_name=None):
    job_doc=frappe.get_doc('Label Print Job',job); row=_job_row(job_doc,serial_no,row_name)
    return _mark_failed(job_doc,row,error_message)


def _mark_failed(job_doc,row,error_message=None):
    row.status='Failed'; row.attempts=(row.attempts or 0)+1; row.error_message=str(error_message or _('Unknown printer error'))[:1000]; job_doc.status='Paused'; _save_job_progress(job_doc); return True


def _refresh_job_status(job_doc):
    printed=len([r for r in job_doc.items if r.status=='Printed']); pending=len([r for r in job_doc.items if r.status!='Printed']); job_doc.printed_labels=printed; job_doc.pending_labels=pending; job_doc.last_completed_serial=next((r.serial_no for r in reversed(job_doc.items) if r.status=='Printed'),''); job_doc.status='Completed' if pending==0 else 'Printing'; job_doc.db_update()


@frappe.whitelist()
def find_open_job(source_doctype, source_name, template):
    """An existing not-yet-completed Print Job for this exact document +
    template, if any, so the UI can offer to resume it instead of creating
    a duplicate job that would reprint already-completed labels."""
    return frappe.db.get_value(
        'Label Print Job',
        {
            'source_doctype': source_doctype,
            'source_name': source_name,
            'template': template,
            'docstatus': 1,
            'status': ['in', ['Queued', 'Printing', 'Paused']],
        },
        'name',
        order_by='creation desc',
    )


@frappe.whitelist()
def get_job_pdf(job, start=1):
    """Every not-yet-printed label of one Print Job -- or of several (a JSON
    list, for batch printing) -- as one PDF: one page per label at the
    exact label size. Read-only: a browser print dialog gives no
    confirmation, so the frontend asks the user and then calls
    mark_printed per label, exactly as the thermal path does."""
    from .governance import template_for_job
    from .pdf_render import render_jobs_pdf

    jobs = frappe.parse_json(job) if isinstance(job, str) and job.lstrip().startswith('[') else [job]
    batches = []
    for name in jobs:
        job_doc = frappe.get_doc('Label Print Job', name)
        job_doc.check_permission('read')
        rows = [r for r in job_doc.items if r.status in ('Pending', 'Failed', 'Paused')]
        if rows:
            batches.append((template_for_job(job_doc), frappe.get_doc(job_doc.source_doctype, job_doc.source_name), rows, job_doc.items))
    if not batches:
        frappe.throw(_('Nothing pending to print.'))
    frappe.local.response.filename = f'{jobs[0]}.pdf' if len(jobs) == 1 else 'labels.pdf'
    frappe.local.response.filecontent = render_jobs_pdf(batches, start=cint(start) or 1)
    frappe.local.response.type = 'pdf'  # inline, not forced download -- lets the browser's own PDF viewer print it


@frappe.whitelist()
def find_reprint_source(serial_no):
    rows=frappe.db.sql('''select source_doctype, source_name, template, template_version, printer from `tabLabel Print Log` where serial_no=%s order by printed_on desc limit 1''',serial_no,as_dict=True)
    return rows[0] if rows else None


# ---- Network printing straight from the server ------------------------------
# For printers reachable from the ERPNext server over TCP (raw port 9100):
# any brand, no software on the workstation. The server must be on the same
# network as the printer (or reach it through a VPN / port forward) -- a
# cloud-hosted site cannot see a printer on an office LAN by itself.

def send_to_network_printer(printer_doc, payload):
    import socket

    host = (printer_doc.get('ip_address') or '').strip()
    port = cint(printer_doc.get('port')) or 9100
    if not host:
        frappe.throw(_('Printer {0} has no IP Address.').format(printer_doc.name))
    data = payload if isinstance(payload, bytes) else str(payload).encode('utf-8')
    try:
        with socket.create_connection((host, port), timeout=8) as conn:
            conn.sendall(data)
    except OSError as e:
        frappe.throw(_('Could not reach printer {0} at {1}:{2} from the server: {3}').format(printer_doc.name, host, port, e))


@frappe.whitelist()
def print_job_on_server(job):
    """Print every not-yet-printed label of a job on its network printer.
    Stops at the first failure and leaves the rest pending, exactly like
    the browser path, so the job can be resumed."""
    job_doc = frappe.get_doc('Label Print Job', job)
    job_doc.check_permission('read')
    printer_doc = frappe.get_doc('Manage Printer', job_doc.printer)
    if printer_doc.get('connection_type') != SERVER_CONNECTION:
        frappe.throw(_('Printer {0} is not set up for direct network printing.').format(printer_doc.name))
    from .governance import template_for_job

    template = template_for_job(job_doc)
    source = frappe.get_doc(job_doc.source_doctype, job_doc.source_name)
    result = {'printed': 0, 'failed': 0, 'error': None}
    pending = [r.name for r in job_doc.items if r.status in ('Pending', 'Failed', 'Paused')]
    total = len(job_doc.items)
    ups = media_layout(template).cols if media_layout(template).kind == 'roll' else 1
    for start in range(0, len(pending), ups):  # one physical row of the roll at a time
        chunk = pending[start:start + ups]
        job_doc = frappe.get_doc('Label Print Job', job)
        rows = [next(r for r in job_doc.items if r.name == name) for name in chunk]
        try:
            labels = [(_job_child_row(template, source, row), row.serial_no, job_doc.items.index(row) + 1) for row in rows]
            send_to_network_printer(printer_doc, render_label_row(template, source, labels, job_doc.printer, label_count=total))
        except Exception as e:
            frappe.clear_messages() if hasattr(frappe, 'clear_messages') else None
            result['failed'] += len(rows)
            result['error'] = str(e)
            for name in chunk:
                job_doc = frappe.get_doc('Label Print Job', job)
                _mark_failed(job_doc, next(r for r in job_doc.items if r.name == name), str(e))
            break
        for name in chunk:
            job_doc = frappe.get_doc('Label Print Job', job)
            _mark_printed(job_doc, next(r for r in job_doc.items if r.name == name))
            result['printed'] += 1
    return result


def _test_label_code(printer_doc):
    """A small test label in the printer's own language, built exactly like
    a real label -- so it carries the same darkness / speed / media
    settings a real label would (ERPNext settings mode), or none of them
    (printer's own settings). The bottom line says which."""
    own = (printer_doc.get('settings_source') or '') != 'ERPNext settings'
    mode = "Printer's own settings" if own else f"ERPNext: darkness {cint(printer_doc.get('darkness'))}, {printer_doc.get('print_method') or ''}"
    template = frappe._dict(label_width_mm=50, label_height_mm=25, media_type=None, print_method=printer_doc.get('print_method'), source_child_table=None, objects=[
        frappe._dict(object_type='Text', content='Label Printing test', x_mm=3, y_mm=2, width_mm=44, height_mm=5, font_size=32),
        frappe._dict(object_type='Text', content=str(printer_doc.get('printer_name') or printer_doc.name), x_mm=3, y_mm=8, width_mm=44, height_mm=4, font_size=24),
        frappe._dict(object_type='Text', content=str(frappe.utils.now_datetime())[:19], x_mm=3, y_mm=12.5, width_mm=44, height_mm=4, font_size=24),
        frappe._dict(object_type='Text', content=mode, x_mm=3, y_mm=17, width_mm=44, height_mm=4, font_size=20, shrink_to_fit=1),
        frappe._dict(object_type='Rectangle', x_mm=1, y_mm=1, width_mm=48, height_mm=23, font_size=2),
    ])
    elements = resolve_template(template, LabelContext(frappe._dict(doctype=None, name='TEST')))
    return render_elements(template, elements, printer_doc)


@frappe.whitelist()
def test_label(printer):
    """Test label for any printer: sent by the server to a network printer,
    returned for the workstation to send to a Browser Print printer."""
    printer_doc = frappe.get_doc('Manage Printer', printer)
    printer_doc.check_permission('read')
    code = _test_label_code(printer_doc)
    sent = False
    if printer_doc.get('connection_type') == SERVER_CONNECTION:
        send_to_network_printer(printer_doc, code)
        sent = True
    return {'code': code, 'sent': sent, 'printer': printer_doc.as_dict()}


@frappe.whitelist()
def test_print_on_server(printer):
    """Kept for older scripts: one test label on a network printer."""
    return bool(test_label(printer).get('sent'))


# ---- printer maintenance commands -------------------------------------------------
# Fixed commands only (never free text from the browser). A network printer
# receives them from the server; for a Browser Print printer the code is
# returned and the workstation sends it.
PRINTER_COMMANDS = {
    'calibrate': {
        'ZPL': '~JC',            # measure the label length and gap; fixes "feeds several blank labels"
        'TSPL': 'GAPDETECT\r\n',
    },
    'config_label': {
        'ZPL': '~WC',            # prints the printer's current configuration (darkness, mode, label length...)
        'TSPL': 'SELFTEST\r\n',
    },
    'save_settings': {
        'ZPL': '^XA^JUS^XZ',     # keep the current settings after power-off
        'TSPL': '',
    },
}


@frappe.whitelist()
def printer_command(printer, command):
    printer_doc = frappe.get_doc('Manage Printer', printer)
    printer_doc.check_permission('write')
    language = printer_doc.get('printer_language') or 'ZPL'
    code = (PRINTER_COMMANDS.get(command) or {}).get(language)
    if code is None:
        frappe.throw(_('Unknown printer command.'))
    if not code:
        frappe.throw(_('{0} printers have no such command.').format(language))
    sent = False
    if printer_doc.get('connection_type') == SERVER_CONNECTION:
        send_to_network_printer(printer_doc, code)
        sent = True
    return {'code': code, 'sent': sent, 'printer': printer_doc.as_dict()}
