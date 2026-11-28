"""What to print for a document: the single place that decides how many
labels a template produces and what identifies each one. Used by the Print
Label page, the Labels button on forms, batch printing from list views and
auto-print on submit, so all four agree.

Quantity rules (Label Template > Label Quantity):
  Automatic                 serial numbers when the row has them, else one per row;
                            one per document for a document-level template
  One per Document          always exactly one
  One per Row               one per child row, even when the row has serials
  One per Unit of Quantity  serial numbers when present, else ceil(qty) per row
  From a Field              the number in a field of the row / document
                            (e.g. number of packages)
"""
import math

import frappe
from frappe import _
from frappe.utils import cint, flt

MAX_LABELS = 1000
OPEN_STATUSES = ('Queued', 'Printing', 'Paused')


def make_ids(base, count):
    """Label identities for `count` labels: 'DN-0001' for one,
    'DN-0001-1', 'DN-0001-2', ... for several. Mirrors
    label_printing.make_ids in label_printing.js."""
    count = max(0, min(MAX_LABELS, cint(count)))
    if count == 1:
        return [base]
    return [f'{base}-{n}' for n in range(1, count + 1)]


def row_serials(row):
    """Serial numbers on a child row, from its Serial and Batch Bundle
    (v15+/v16 default) or the legacy serial_no text field."""
    serials = []
    bundle = row.get('serial_and_batch_bundle')
    if bundle and frappe.db.exists('Serial and Batch Bundle', bundle):
        serials = [e.serial_no for e in frappe.get_doc('Serial and Batch Bundle', bundle).get('entries') or [] if e.get('serial_no')]
    if not serials and row.get('serial_no'):
        serials = [p.strip() for p in str(row.get('serial_no')).replace(',', '\n').split('\n') if p.strip()]
    return serials


def _used_fields(template):
    from .api import get_template_filter_fields

    return get_template_filter_fields(template.name) if template.get('name') else []


def _is_empty(value):
    return value is None or value == ''


def _field_count(template, parent, row=None):
    fieldname = (template.get('quantity_field') or '').strip()
    if not fieldname:
        return 1
    value = None
    if row is not None and row.get(fieldname) is not None:
        value = row.get(fieldname)
    elif parent.get(fieldname) is not None:
        value = parent.get(fieldname)
    return max(0, min(MAX_LABELS, int(math.ceil(flt(value)))))


def get_plan(template, parent):
    rule = template.get('quantity_rule') or 'Automatic'
    used = _used_fields(template)
    table = template.get('source_child_table')
    plan = {'per_row': bool(table), 'rule': rule, 'groups': [], 'unresolved': [], 'default_copies': 1, 'missing': []}

    if not table:
        plan['default_copies'] = _field_count(template, parent) if rule == 'From a Field' else 1
        plan['missing'] = [f['label'] for f in used if f['scope'] == 'parent' and _is_empty(parent.get(f['value']))]
        return plan

    for row in parent.get(table) or []:
        title = row.get('item_code') or row.get('item') or f'#{row.idx}'
        base = f'{parent.name}-{row.idx}'
        tracked = bool(row.get('serial_and_batch_bundle') or row.get('serial_no'))
        serials = row_serials(row) if (tracked and rule != 'One per Row') else []
        if serials:
            ids, by_quantity = serials, False
        elif tracked and rule not in ('One per Row', 'From a Field'):
            # Serial-tracked, but the serials could not be read. Never invent
            # an identity for a row that should carry real serial numbers.
            plan['unresolved'].append(title)
            continue
        else:
            if rule == 'One per Unit of Quantity':
                count = int(math.ceil(flt(row.get('qty')))) or 1
            elif rule == 'From a Field':
                count = _field_count(template, parent, row)
            else:
                count = 1
            ids, by_quantity = make_ids(base, count), True
        values = []
        for f in used:
            value = row.get(f['value']) if f['scope'] == 'child' else parent.get(f['value'])
            values.append({'label': f['label'], 'value': '' if _is_empty(value) else str(value), 'empty': _is_empty(value)})
        plan['groups'].append({
            'row_idx': row.idx, 'base': base, 'ids': ids, 'by_quantity': by_quantity,
            'item_code': title, 'item_name': row.get('item_name') or '',
            'warehouse': row.get('warehouse') or row.get('t_warehouse') or row.get('s_warehouse') or '',
            'qty': row.get('qty') if row.get('qty') is not None else '', 'uom': row.get('uom') or row.get('stock_uom') or '',
            'values': values, 'missing': [v['label'] for v in values if v['empty']],
        })
    return plan


@frappe.whitelist()
def get_print_plan(template, source_doctype, source_name):
    template_doc = frappe.get_doc('Label Template', template)
    parent = frappe.get_doc(source_doctype, source_name)
    parent.check_permission('read')
    return get_plan(template_doc, parent)


def already_printed(source_doctype, source_name, template):
    return set(frappe.db.get_all(
        'Label Print Log',
        filters={'source_doctype': source_doctype, 'source_name': source_name, 'template': template},
        pluck='serial_no',
    ))


def create_jobs_for_document(template_doc, parent, include_printed=False, printer=None):
    """Print Jobs for everything the template's quantity rule yields for
    one document. Labels already in the print log are left out unless
    asked for, so running this twice never prints duplicates."""
    from .print_api import create_job

    from .governance import ensure_printer_fits, pick_printer, template_applies

    if not template_applies(template_doc, parent):
        return [], 0  # the template's "Use This Template Only When" does not match this document
    printer = printer or pick_printer(template_doc, parent.doctype, parent.name)
    # batch and auto-print never send a label to a printer loaded with another size
    ensure_printer_fits(frappe.get_doc('Manage Printer', printer), template_doc)
    plan = get_plan(template_doc, parent)
    printed = set() if include_printed else already_printed(parent.doctype, parent.name, template_doc.name)
    jobs, labels = [], 0
    if plan['per_row']:
        for group in plan['groups']:
            ids = [i for i in group['ids'] if i not in printed]
            if ids:
                jobs.append(create_job(template_doc, parent.doctype, parent.name, printer, ids, group['row_idx']))
                labels += len(ids)
    else:
        ids = [i for i in make_ids(parent.name, plan['default_copies']) if i not in printed]
        if ids:
            jobs.append(create_job(template_doc, parent.doctype, parent.name, printer, ids))
            labels += len(ids)
    return jobs, labels


@frappe.whitelist()
def create_batch_jobs(template, source_doctype, names, include_printed=0):
    """Print Jobs for several documents at once (list-view batch printing
    and auto-print). Returns the job names; the caller prints them."""
    names = frappe.parse_json(names) if isinstance(names, str) else (names or [])
    if not names:
        frappe.throw(_('Select at least one document.'))
    if len(names) > 200:
        frappe.throw(_('Print at most 200 documents at a time.'))
    template_doc = frappe.get_doc('Label Template', template)
    if template_doc.status != 'Active':
        frappe.throw(_('Only an Active template can be printed.'))
    if template_doc.source_doctype != source_doctype:
        frappe.throw(_('Template {0} is for {1}, not {2}.').format(template, template_doc.source_doctype, source_doctype))
    jobs, labels, skipped = [], 0, []
    for name in names:
        parent = frappe.get_doc(source_doctype, name)
        parent.check_permission('read')
        doc_jobs, doc_labels = create_jobs_for_document(template_doc, parent, include_printed=cint(include_printed))
        if not doc_jobs:
            skipped.append(name)
        jobs.extend(doc_jobs)
        labels += doc_labels
    return {'jobs': jobs, 'labels': labels, 'skipped': skipped, 'printer': template_doc.printer}
