"""Starter label templates and label stock sizes.

A starter creates a Draft Label Template with a sensible layout that the
user then adjusts in the designer. Objects whose fields do not exist on
the site's DocType (customised or older ERPNext) are left out rather than
failing, so a starter always creates something usable.
"""
import frappe
from frappe import _

from .layout import object_fields

# width x height in mm
STOCK_SIZES = [
    {'label': '100 x 150 mm - shipping (4 x 6 in)', 'width': 100, 'height': 150},
    {'label': '100 x 100 mm', 'width': 100, 'height': 100},
    {'label': '100 x 75 mm', 'width': 100, 'height': 75},
    {'label': '100 x 50 mm', 'width': 100, 'height': 50},
    {'label': '75 x 50 mm', 'width': 75, 'height': 50},
    {'label': '60 x 40 mm', 'width': 60, 'height': 40},
    {'label': '50 x 30 mm', 'width': 50, 'height': 30},
    {'label': '50 x 25 mm - serial / item', 'width': 50, 'height': 25},
    {'label': '40 x 30 mm', 'width': 40, 'height': 30},
    {'label': '38 x 25 mm', 'width': 38, 'height': 25},
    {'label': '25 x 15 mm - small asset', 'width': 25, 'height': 15},
    # multi-column rolls
    {'label': 'Roll, 2 across: 50 x 25 mm, 3 mm gap', 'width': 50, 'height': 25, 'cols': 2, 'hgap': 3},
    {'label': 'Roll, 2 across: 38 x 25 mm, 3 mm gap', 'width': 38, 'height': 25, 'cols': 2, 'hgap': 3},
    {'label': 'Roll, 3 across: 33 x 15 mm, 2 mm gap', 'width': 33, 'height': 15, 'cols': 3, 'hgap': 2},
    # A4 sheets (typical die-cut layouts; margins vary by brand -- print one test page and adjust)
    {'label': 'A4 sheet, 65 labels: 38.1 x 21.2 mm (5 x 13)', 'width': 38.1, 'height': 21.2, 'page': 'A4 Sheet', 'cols': 5, 'rows': 13, 'left': 4.75, 'top': 10.7, 'hgap': 2.5, 'vgap': 0},
    {'label': 'A4 sheet, 24 labels: 63.5 x 33.9 mm (3 x 8)', 'width': 63.5, 'height': 33.9, 'page': 'A4 Sheet', 'cols': 3, 'rows': 8, 'left': 7.25, 'top': 12.9, 'hgap': 2.5, 'vgap': 0},
    {'label': 'A4 sheet, 21 labels: 63.5 x 38.1 mm (3 x 7)', 'width': 63.5, 'height': 38.1, 'page': 'A4 Sheet', 'cols': 3, 'rows': 7, 'left': 7.25, 'top': 15.15, 'hgap': 2.5, 'vgap': 0},
    {'label': 'A4 sheet, 14 labels: 99.1 x 38.1 mm (2 x 7)', 'width': 99.1, 'height': 38.1, 'page': 'A4 Sheet', 'cols': 2, 'rows': 7, 'left': 4.65, 'top': 15.15, 'hgap': 2.5, 'vgap': 0},
    {'label': 'A4 sheet, 8 labels: 99.1 x 67.7 mm (2 x 4)', 'width': 99.1, 'height': 67.7, 'page': 'A4 Sheet', 'cols': 2, 'rows': 4, 'left': 4.65, 'top': 13.1, 'hgap': 2.5, 'vgap': 0},
    {'label': 'A4 sheet, 4 labels: 105 x 148.5 mm (2 x 2)', 'width': 105, 'height': 148.5, 'page': 'A4 Sheet', 'cols': 2, 'rows': 2, 'left': 0, 'top': 0, 'hgap': 0, 'vgap': 0},
]


def T(content, x, y, w, h, size=28, **kw):
    return dict(object_type='Text', content=content, x_mm=x, y_mm=y, width_mm=w, height_mm=h, font_size=size, **kw)


STARTERS = {
    'shipping': {
        'title': 'Shipping label', 'description': 'Delivery Note - 100 x 150 mm, one per carton',
        'source_doctype': 'Delivery Note', 'child': None, 'width': 100, 'height': 150, 'button': 'Print Shipping Label',
        'objects': [
            T('{company}', 5, 5, 90, 6, 36),
            dict(object_type='Line', x_mm=3, y_mm=13, width_mm=94, height_mm=0, font_size=3),
            T('SHIP TO', 5, 16, 30, 4, 22),
            T('{customer_name}', 5, 21, 90, 8, 44, shrink_to_fit=1),
            T('{shipping_address}', 5, 31, 90, 30, 30, wrap=1, max_lines=6),
            dict(object_type='Line', x_mm=3, y_mm=64, width_mm=94, height_mm=0, font_size=3),
            T('Delivery Note', 5, 67, 40, 4, 22),
            T('{name}', 5, 72, 55, 6, 36),
            T('Date: {posting_date}', 62, 67, 34, 4, 24),
            T('PO: {po_no}', 62, 73, 34, 4, 24, hide_if_empty=1),
            T('Transporter: {transporter_name}', 5, 81, 90, 4, 24, hide_if_empty=1),
            T('LR No: {lr_no}', 5, 87, 90, 4, 24, hide_if_empty=1),
            dict(object_type='Barcode', content='{name}', barcode_type='Code 128', x_mm=12, y_mm=97, width_mm=76, height_mm=22, show_text=1),
            T('Carton {label_no} of {label_count}', 5, 132, 90, 10, 56, alignment='Center', inverse=1),
        ],
    },
    'serial': {
        'title': 'Serial number label', 'description': 'Purchase Receipt items - 50 x 25 mm, one per serial number',
        'source_doctype': 'Purchase Receipt', 'child': 'Purchase Receipt Item', 'width': 50, 'height': 25, 'button': 'Print Serial Labels',
        'objects': [
            T('{item_code}', 2, 2, 31, 4, 28, shrink_to_fit=1),
            T('{item_name}', 2, 7, 31, 7, 20, wrap=1, max_lines=2),
            T('S/N', 2, 16, 8, 3, 18),
            T('{serial_no}', 2, 19, 31, 4, 26, shrink_to_fit=1),
            dict(object_type='DataMatrix', content='{serial_no}', x_mm=35, y_mm=4, width_mm=13, data_matrix_scale=4),
        ],
    },
    'item': {
        'title': 'Item label', 'description': 'Item - 50 x 25 mm with barcode',
        'source_doctype': 'Item', 'child': None, 'width': 50, 'height': 25, 'button': 'Print Item Label',
        'objects': [
            T('{item_name}', 2, 2, 46, 7, 24, wrap=1, max_lines=2),
            dict(object_type='Barcode', content='{item_code}', barcode_type='Code 128', x_mm=4, y_mm=10, width_mm=42, height_mm=9, show_text=1),
        ],
    },
    'batch': {
        'title': 'Batch label with expiry', 'description': 'Batch - 75 x 50 mm',
        'source_doctype': 'Batch', 'child': None, 'width': 75, 'height': 50, 'button': 'Print Batch Label',
        'objects': [
            T('{item_name}', 3, 3, 69, 10, 32, wrap=1, max_lines=2),
            T('Item: {item}', 3, 15, 69, 4, 24),
            T('Batch: {name}', 3, 21, 40, 5, 30),
            T('Mfg: {manufacturing_date}', 3, 28, 40, 4, 24, hide_if_empty=1),
            T('Exp: {expiry_date}', 3, 33, 40, 5, 30, hide_if_empty=1),
            dict(object_type='DataMatrix', content='{name}', x_mm=52, y_mm=20, width_mm=18, data_matrix_scale=5),
            dict(object_type='Rectangle', x_mm=1, y_mm=1, width_mm=73, height_mm=48, font_size=2),
        ],
    },
    'pallet': {
        'title': 'Pallet / dispatch label', 'description': 'Delivery Note - 100 x 150 mm, large text for the warehouse',
        'source_doctype': 'Delivery Note', 'child': None, 'width': 100, 'height': 150, 'button': 'Print Pallet Label',
        'objects': [
            T('{customer_name}', 5, 6, 90, 22, 64, wrap=1, max_lines=2, alignment='Center'),
            dict(object_type='Line', x_mm=3, y_mm=32, width_mm=94, height_mm=0, font_size=4),
            T('{shipping_address}', 5, 36, 90, 34, 34, wrap=1, max_lines=6),
            dict(object_type='QR Code', content='{name}', x_mm=8, y_mm=76, width_mm=32, data_matrix_scale=7),
            T('{name}', 46, 78, 50, 8, 44, shrink_to_fit=1),
            T('{posting_date}', 46, 90, 50, 6, 32),
            T('PALLET {label_no} / {label_count}', 5, 124, 90, 16, 88, alignment='Center', inverse=1),
        ],
    },
}


@frappe.whitelist()
def get_starters():
    return {
        'starters': [{'value': key, 'title': s['title'], 'description': s['description'], 'source_doctype': s['source_doctype']} for key, s in STARTERS.items()],
        'stock_sizes': STOCK_SIZES,
    }


@frappe.whitelist()
def create_from_starter(starter, printer, template_name=None):
    """Create a Draft Label Template from a starter; returns its name."""
    frappe.has_permission('Label Template', 'create', throw=True)
    spec = STARTERS.get(starter)
    if not spec:
        frappe.throw(_('Unknown starter template.'))
    if not frappe.db.exists('DocType', spec['source_doctype']):
        frappe.throw(_('{0} is not available on this site.').format(spec['source_doctype']))
    if not printer:
        frappe.throw(_('Choose a printer.'))

    parent_meta = frappe.get_meta(spec['source_doctype'])
    valid = {f.fieldname for f in parent_meta.fields} | {'name'}
    child_table = None
    if spec['child']:
        table_field = next((f for f in parent_meta.fields if f.fieldtype == 'Table' and f.options == spec['child']), None)
        if table_field:
            child_table = table_field.fieldname
            valid |= {f.fieldname for f in frappe.get_meta(spec['child']).fields}

    objects, skipped = [], []
    for index, obj in enumerate(spec['objects']):
        missing = [f for f in object_fields(obj) if f not in valid]
        if missing:
            skipped.extend(missing)
            continue
        objects.append(dict(obj, z_index=index + 1, rotation='0', alignment=obj.get('alignment') or 'Left'))

    base = (template_name or spec['title']).strip()
    name, n = base, 1
    while frappe.db.exists('Label Template', name):
        n += 1
        name = f'{base} {n}'

    doc = frappe.get_doc({
        'doctype': 'Label Template', 'template_name': name, 'print_button_label': spec['button'] if name == base else f"{spec['button']} {n}",
        'source_doctype': spec['source_doctype'], 'source_child_doctype': spec['child'] if child_table else None,
        'source_child_table': child_table, 'printer': printer, 'status': 'Draft',
        'label_width_mm': spec['width'], 'label_height_mm': spec['height'], 'number_of_ups': 1,
        'media_type': 'Gap / Notch', 'print_method': 'Direct Thermal', 'orientation': 'Normal',
        'quantity_rule': 'Automatic', 'version': 1, 'objects': objects,
    })
    doc.insert()
    return {'name': doc.name, 'skipped_fields': sorted(set(skipped))}
