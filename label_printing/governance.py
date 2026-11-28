"""Template approval, version history and printer rules.

Hooked through doc_events (hooks.py) rather than the DocType controller so
it applies however the template is saved.

Approval: anyone who can edit templates may design and save Draft /
Pending Approval. Only an approver (Label Printing Administrator or System
Manager) may make a template Active or change the layout of one that is
already Active -- an Active template is what prints on the shop floor.

Versions: every saved layout change is kept as a Label Template Version.
A version can be restored, and a Print Job always renders with the
version it was created with, so resuming or reprinting never silently
picks up a newer layout.
"""
import json

import frappe
from frappe import _
from frappe.utils import cint, flt

from .layout import LabelContext, as_template, evaluate_condition

APPROVER_ROLES = {'Label Printing Administrator', 'System Manager'}
TEMPLATE_KEYS = ('label_width_mm', 'label_height_mm', 'page_format', 'sheet_rows', 'sheet_margin_left_mm', 'sheet_margin_top_mm',
                 'sheet_width_mm', 'sheet_height_mm', 'number_of_ups', 'orientation', 'media_type', 'vertical_gap_mm',
                 'horizontal_gap_mm', 'source_doctype', 'source_child_doctype', 'source_child_table')
OBJECT_KEYS = ('object_type', 'content', 'fieldname', 'fixed_text', 'barcode_type', 'font', 'font_size', 'alignment', 'wrap',
               'max_lines', 'shrink_to_fit', 'inverse', 'hide_if_empty', 'show_text', 'print_condition', 'table_field',
               'x_mm', 'y_mm', 'width_mm', 'height_mm', 'rotation', 'data_matrix_scale', 'image_url', 'image_fit', 'z_index', 'locked')


def is_approver(user=None):
    user = user or frappe.session.user
    return user == 'Administrator' or bool(APPROVER_ROLES.intersection(frappe.get_roles(user)))


def snapshot_of(doc):
    data = {key: doc.get(key) for key in TEMPLATE_KEYS}
    data['objects'] = [{key: obj.get(key) for key in OBJECT_KEYS} for obj in (doc.get('objects') or [])]
    return data


def signature(doc):
    return json.dumps(snapshot_of(doc), sort_keys=True, default=str)


def validate_template(doc, method=None):
    before = doc.get_doc_before_save() if not doc.is_new() else None
    changed = bool(before) and signature(before) != signature(doc)
    if doc.is_new():
        doc.version = 1
    elif changed:
        doc.version = cint(before.version or 1) + 1

    was_active = bool(before) and before.status == 'Active'
    if doc.status == 'Active' and not was_active:
        if not is_approver():
            frappe.throw(_('Only a Label Printing Administrator can make a template Active. Set the status to Pending Approval and ask one to approve it.'))
        doc.approved_by = frappe.session.user
        doc.approved_on = frappe.utils.now_datetime()
    elif doc.status == 'Active' and was_active and changed:
        if not is_approver():
            frappe.throw(_('This template is Active and in use. Ask a Label Printing Administrator to change it, or set its status to Draft first (it stops printing until approved again).'))
        doc.approved_by = frappe.session.user
        doc.approved_on = frappe.utils.now_datetime()


def after_template_save(doc, method=None):
    """Keep a snapshot of every distinct layout."""
    try:
        from .auto_print import clear_cache

        clear_cache()
        snapshot = signature(doc)
        last = frappe.db.get_all('Label Template Version', filters={'template': doc.name}, fields=['name', 'snapshot', 'version'],
                                 order_by='creation desc', limit=1)
        if last and last[0].snapshot == snapshot and cint(last[0].version) == cint(doc.version):
            if doc.status != frappe.db.get_value('Label Template Version', last[0].name, 'status'):
                frappe.db.set_value('Label Template Version', last[0].name, 'status', doc.status, update_modified=False)
            return
        frappe.get_doc({
            'doctype': 'Label Template Version', 'template': doc.name, 'version': cint(doc.version) or 1, 'status': doc.status,
            'saved_by': frappe.session.user, 'saved_on': frappe.utils.now_datetime(), 'snapshot': snapshot,
        }).insert(ignore_permissions=True)
    except Exception:
        frappe.log_error(frappe.get_traceback(), 'Label Printing: could not store template version')


@frappe.whitelist()
def get_versions(template):
    frappe.has_permission('Label Template', 'read', throw=True)
    return frappe.db.get_all('Label Template Version', filters={'template': template},
                             fields=['name', 'version', 'status', 'saved_by', 'saved_on'], order_by='creation desc', limit=50)


@frappe.whitelist()
def restore_version(template, version_name):
    """Put an earlier layout back. The restored layout is saved as a new
    version; unless the user is an approver the template becomes Draft."""
    doc = frappe.get_doc('Label Template', template)
    doc.check_permission('write')
    row = frappe.db.get_value('Label Template Version', {'name': version_name, 'template': template}, ['snapshot', 'version'], as_dict=True)
    if not row:
        frappe.throw(_('That version does not belong to this template.'))
    data = json.loads(row.snapshot)
    for key in TEMPLATE_KEYS:
        if key in data:
            doc.set(key, data[key])
    doc.set('objects', [])
    for obj in data.get('objects') or []:
        doc.append('objects', obj)
    if not is_approver():
        doc.status = 'Draft'
    doc.save()
    return {'version': doc.version, 'restored_from': row.version, 'status': doc.status}


def template_for_job(job_doc):
    """The template as it was when the job was created (falls back to the
    current one when no snapshot of that version exists)."""
    current = frappe.get_doc('Label Template', job_doc.template)
    wanted = cint(job_doc.get('template_version'))
    if not wanted or wanted == cint(current.version):
        return current
    snapshot = frappe.db.get_value('Label Template Version', {'template': current.name, 'version': wanted}, 'snapshot', order_by='creation desc')
    if not snapshot:
        return current
    data = json.loads(snapshot)
    data.update({'name': current.name, 'printer': current.printer, 'version': wanted})
    return as_template(data)


# ---- which template / which printer ----------------------------------------------

def template_applies(template_doc, parent):
    return evaluate_condition(template_doc.get('print_condition'), LabelContext(parent))


def _document_warehouses(doc):
    found = set()
    for key in ('set_warehouse', 'warehouse', 'from_warehouse', 'to_warehouse', 'set_target_warehouse'):
        if doc.get(key):
            found.add(doc.get(key))
    for df in frappe.get_meta(doc.doctype).get_table_fields():
        for row in doc.get(df.fieldname) or []:
            for key in ('warehouse', 't_warehouse', 's_warehouse'):
                if row.get(key):
                    found.add(row.get(key))
    return found


def resolve_printer(template_doc, source_doctype, source_name, user=None):
    """Printer for this print: the first enabled Label Printer Rule (lowest
    priority number) whose user / warehouse / document type / template all
    match, otherwise the template's own printer."""
    rules = frappe.db.get_all('Label Printer Rule', filters={'enabled': 1},
                              fields=['printer', 'user', 'warehouse', 'source_doctype', 'template'], order_by='priority asc, creation asc')
    if not rules:
        return template_doc.printer
    user = user or frappe.session.user
    warehouses = None
    for rule in rules:
        if rule.user and rule.user != user:
            continue
        if rule.source_doctype and rule.source_doctype != source_doctype:
            continue
        if rule.template and rule.template != template_doc.name:
            continue
        if rule.warehouse:
            if warehouses is None:
                try:
                    warehouses = _document_warehouses(frappe.get_doc(source_doctype, source_name))
                except Exception:
                    warehouses = set()
            if rule.warehouse not in warehouses:
                continue
        if frappe.db.get_value('Manage Printer', rule.printer, 'enabled'):
            return rule.printer
    return template_doc.printer


# ---- loaded label size --------------------------------------------------------------
# One workstation can have several printers (same model or not), each with a
# different roll. Every Manage Printer records the label size loaded in it;
# a label goes only to a printer whose roll matches its template.

SIZE_TOLERANCE_MM = 1.0
PRINTER_FIELDS = ['name', 'printer_name', 'printer_model', 'connection_type', 'printer_language', 'browser_print_name',
                  'ip_address', 'port', 'loaded_label_width_mm', 'loaded_label_height_mm', 'loaded_label_note',
                  'settings_source', 'darkness', 'print_method']


def size_matches(printer, template_doc):
    """True / False, or None when the printer's loaded size is not recorded
    (such a printer is treated as taking any size)."""
    width, height = flt(printer.get('loaded_label_width_mm')), flt(printer.get('loaded_label_height_mm'))
    if not width or not height:
        return None
    return (abs(width - flt(template_doc.get('label_width_mm'))) <= SIZE_TOLERANCE_MM
            and abs(height - flt(template_doc.get('label_height_mm'))) <= SIZE_TOLERANCE_MM)


def loaded_text(printer):
    width, height = flt(printer.get('loaded_label_width_mm')), flt(printer.get('loaded_label_height_mm'))
    return f'{width:g} x {height:g} mm' if width and height else ''


def ensure_printer_fits(printer_doc, template_doc, allow_mismatch=False):
    """Stop a label going to a printer loaded with a different label size."""
    if size_matches(printer_doc, template_doc) is False and not allow_mismatch:
        frappe.throw(
            _('Printer {0} has {1} labels loaded, but this label is {2} x {3} mm. Choose a printer with the right roll, or update the loaded label size on the printer.').format(
                printer_doc.get('printer_name') or printer_doc.get('name'), loaded_text(printer_doc),
                f"{flt(template_doc.get('label_width_mm')):g}", f"{flt(template_doc.get('label_height_mm')):g}"),
            title=_('Wrong label size in the printer'),
        )


def pick_printer(template_doc, source_doctype, source_name):
    """Printer for a print nobody chose a printer for (batch, auto-print,
    print by serial number): the rule / template printer if its roll
    matches, otherwise the first enabled printer with a matching roll.
    If none matches, the rule / template printer is returned and the size
    check in create_print_job reports the mismatch."""
    preferred = resolve_printer(template_doc, source_doctype, source_name)
    printer = frappe.db.get_value('Manage Printer', preferred, PRINTER_FIELDS, as_dict=True) if preferred else None
    if printer and size_matches(printer, template_doc) is not False:
        return preferred
    for other in frappe.db.get_all('Manage Printer', filters={'enabled': 1}, fields=PRINTER_FIELDS, order_by='creation asc'):
        if size_matches(other, template_doc):
            return other.name
    return preferred


@frappe.whitelist()
def get_printer_options(template, source_doctype=None, source_name=None):
    """Every enabled printer with the label size loaded in it and whether
    that fits this template, plus the one to preselect."""
    template_doc = frappe.get_doc('Label Template', template)
    printers = frappe.db.get_all('Manage Printer', filters={'enabled': 1}, fields=PRINTER_FIELDS, order_by='printer_name asc')
    for printer in printers:
        printer['matches'] = size_matches(printer, template_doc)
        printer['loaded'] = loaded_text(printer)
    default = pick_printer(template_doc, source_doctype, source_name) if (source_doctype and source_name) else None
    if not default:
        ordered = sorted(printers, key=lambda p: (p['name'] != template_doc.printer, p['matches'] is False))
        fitting = [p for p in ordered if p['matches'] is not False]
        default = (fitting or ordered or [{}])[0].get('name')
    return {
        'printers': printers, 'default': default,
        'label': {'width': flt(template_doc.label_width_mm), 'height': flt(template_doc.label_height_mm)},
    }


@frappe.whitelist()
def set_loaded_label_size(printer, width, height):
    """Record a roll change. Operators change rolls, so anyone who may use
    the app may do this (it changes nothing else on the printer)."""
    from .api import APP_ROLES

    frappe.only_for(tuple(APP_ROLES))
    width, height = flt(width), flt(height)
    if width <= 0 or height <= 0:
        frappe.throw(_('Enter the label width and height in mm.'))
    frappe.db.set_value('Manage Printer', printer, {'loaded_label_width_mm': width, 'loaded_label_height_mm': height})
    return {'printer': printer, 'loaded': f'{width:g} x {height:g} mm'}


@frappe.whitelist()
def resolve_printer_for(template, source_doctype, source_name):
    template_doc = frappe.get_doc('Label Template', template)
    return frappe.get_doc('Manage Printer', pick_printer(template_doc, source_doctype, source_name)).as_dict()
