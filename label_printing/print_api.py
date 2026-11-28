import os
import frappe
from frappe import _
from frappe.utils import cint, flt
from .zpl import label_start, label_end, text, barcode, datamatrix, qr, pdf417, aztec, line, rectangle, graphic


SERIAL_FIELDS = ('serial_no', 'serial_and_batch_bundle')


def _value(parent, row, fieldname, serial_no=None):
    if not fieldname:
        return ''
    # On a per-serial label the row's serial_no field holds EVERY serial of
    # that row (newline separated) and serial_and_batch_bundle holds the
    # bundle's ID -- neither is what belongs on one label. Resolve both to
    # the single serial this label is being printed for.
    if serial_no and fieldname in SERIAL_FIELDS:
        return str(serial_no)
    if row and row.get(fieldname) is not None:
        return str(row.get(fieldname))
    value = parent.get(fieldname)
    return '' if value is None else str(value)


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


def render_label(template, parent, row=None, serial_no=None, printer=None):
    printer_doc=frappe.get_doc('Manage Printer',printer or template.printer); dpi=cint(printer_doc.dpi) or 203
    zpl=[label_start(template.label_width_mm,template.label_height_mm,dpi,printer_doc)]
    for obj in sorted(template.objects,key=lambda x:x.z_index or 1):
        value=_value(parent,row,obj.fieldname,serial_no) if obj.fieldname else (obj.fixed_text or '')
        # Per-row / per-serial templates: a 2D code always carries the label's own
        # identity (the serial). Document-level templates (e.g. a shipping label)
        # have no serial, so the 2D code carries the field it was mapped to.
        if obj.object_type in ('DataMatrix','QR Code') and template.source_child_table: value=serial_no or value
        if obj.object_type=='DataMatrix': zpl.append(datamatrix(obj.x_mm,obj.y_mm,value,obj.width_mm or 10,obj.rotation or '0',obj.data_matrix_scale or 5,dpi))
        elif obj.object_type=='QR Code': zpl.append(qr(obj.x_mm,obj.y_mm,value,obj.width_mm or 10,obj.rotation or '0',obj.data_matrix_scale or 4,dpi))
        elif obj.object_type=='Barcode': zpl.append(barcode(obj.x_mm,obj.y_mm,value,obj.barcode_type or 'Code 128',obj.height_mm or 12,obj.rotation or '0',True,dpi))
        elif obj.object_type=='PDF417': zpl.append(pdf417(obj.x_mm,obj.y_mm,value,obj.width_mm or 10,obj.height_mm or 18,obj.rotation or '0',dpi))
        elif obj.object_type=='Aztec': zpl.append(aztec(obj.x_mm,obj.y_mm,value,obj.rotation or '0',obj.data_matrix_scale or 3,dpi))
        elif obj.object_type=='Image': zpl.append(_image_zpl(obj.image_url,obj.x_mm,obj.y_mm,obj.width_mm,obj.height_mm,dpi))
        elif obj.object_type=='Text': zpl.append(text(obj.x_mm,obj.y_mm,value,obj.font_size or 28,obj.font or '0',obj.rotation or '0',obj.alignment or 'Left',dpi))
        elif obj.object_type=='Line': zpl.append(line(obj.x_mm,obj.y_mm,obj.width_mm or 1,obj.height_mm or 0,obj.font_size or 2,dpi))
        elif obj.object_type=='Rectangle': zpl.append(rectangle(obj.x_mm,obj.y_mm,obj.width_mm or 1,obj.height_mm or 1,obj.font_size or 2,dpi))
    zpl.append(label_end()); return ''.join(zpl)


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


@frappe.whitelist()
def create_print_job(source_doctype,source_name,template,printer,serials,child_table=None,child_row_idx=None,reprint=False,reprint_reason=None):
    if isinstance(serials,str): serials=frappe.parse_json(serials)
    if not serials: frappe.throw(_('Select at least one serial number.'))
    if reprint and not reprint_reason: frappe.throw(_('Reprint reason is required.'))
    template_doc=frappe.get_doc('Label Template',template)
    if template_doc.status!='Active': frappe.throw(_('Only an Active template can be printed.'))
    _validate_serials_against_source(template_doc,source_doctype,source_name,child_row_idx,serials)
    max_width=flt(frappe.db.get_value('Manage Printer',printer,'maximum_print_width_mm') or 0)
    if max_width and flt(template_doc.label_width_mm)>max_width: frappe.throw(_('Label width exceeds printer maximum printable width.'))
    job=frappe.get_doc({'doctype':'Label Print Job','source_doctype':source_doctype,'source_name':source_name,'template':template,'template_version':template_doc.version,'printer':printer,'reprint':int(bool(reprint)),'reprint_reason':reprint_reason})
    for serial in serials: job.append('items',{'serial_no':serial,'status':'Pending','child_row_idx':child_row_idx or 0})
    job.flags.ignore_permissions=True; job.insert(ignore_permissions=True); job.submit(); return job.name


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
def get_label_zpl(job,serial_no,row_name=None):
    job_doc=frappe.get_doc('Label Print Job',job); row=_job_row(job_doc,serial_no,row_name)
    template=frappe.get_doc('Label Template',job_doc.template); source=frappe.get_doc(job_doc.source_doctype,job_doc.source_name); child_row=None
    if template.source_child_table and row.child_row_idx: child_row=next((r for r in (source.get(template.source_child_table) or []) if int(r.idx)==int(row.child_row_idx)),None)
    return render_label(template,source,child_row,serial_no,job_doc.printer)


@frappe.whitelist()
def mark_printed(job,serial_no,row_name=None):
    job_doc=frappe.get_doc('Label Print Job',job); row=_job_row(job_doc,serial_no,row_name)
    row.status='Printed'; row.attempts=(row.attempts or 0)+1; row.printed_on=frappe.utils.now_datetime(); row.error_message=''; _save_job_progress(job_doc)
    frappe.get_doc({'doctype':'Label Print Log','print_job':job,'source_doctype':job_doc.source_doctype,'source_name':job_doc.source_name,'serial_no':serial_no,'template':job_doc.template,'template_version':job_doc.template_version,'printer':job_doc.printer,'user':frappe.session.user,'printed_on':frappe.utils.now_datetime(),'is_reprint':job_doc.reprint,'reprint_reason':job_doc.reprint_reason}).insert(ignore_permissions=True); _refresh_job_status(job_doc); return True


@frappe.whitelist()
def mark_failed(job,serial_no,error_message=None,row_name=None):
    job_doc=frappe.get_doc('Label Print Job',job); row=_job_row(job_doc,serial_no,row_name)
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
def get_job_pdf(job):
    """Render every not-yet-printed item of a Print Job as one PDF -- one
    page per label, sized exactly to the template's label dimensions --
    for printing on a normal (non-Zebra) printer. Read-only: unlike the
    Zebra path (get_label_zpl + mark_printed per serial, called once the
    browser confirms the send actually succeeded), a browser print dialog
    gives no such confirmation, so this does not touch job/item status --
    the frontend asks the user to confirm printing and then calls the
    existing mark_printed/mark_failed per serial, exactly as it already
    does for Zebra."""
    from .pdf_render import render_job_pdf

    job_doc = frappe.get_doc('Label Print Job', job)
    template = frappe.get_doc('Label Template', job_doc.template)
    source = frappe.get_doc(job_doc.source_doctype, job_doc.source_name)
    rows = [r for r in job_doc.items if r.status in ('Pending', 'Failed', 'Paused')]
    if not rows:
        frappe.throw(_('Nothing pending to print in this job.'))

    pdf = render_job_pdf(template, source, rows)
    frappe.local.response.filename = f'{job}.pdf'
    frappe.local.response.filecontent = pdf
    frappe.local.response.type = 'pdf'  # inline, not forced download -- lets the browser's own PDF viewer print it


@frappe.whitelist()
def find_reprint_source(serial_no):
    rows=frappe.db.sql('''select source_doctype, source_name, template, template_version, printer from `tabLabel Print Log` where serial_no=%s order by printed_on desc limit 1''',serial_no,as_dict=True)
    return rows[0] if rows else None
