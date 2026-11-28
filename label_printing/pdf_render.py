"""HTML/CSS label renderer for normal (non-thermal) printers.

Draws the same resolved elements as the ZPL / TSPL output (see layout.py),
so one design produces every output. Barcodes are rendered server-side to
PNG data URIs (python-barcode, qrcode, ppf.datamatrix) so the PDF needs no
JavaScript. PDF417 and Aztec are thermal-printer-only for now.
"""
import base64
import io
import os

import frappe
from frappe import _
from frappe.utils import flt

from .layout import LabelContext, resolve_template

BARCODE_TYPE_MAP = {
    'Code 128': 'code128',
    'GS1-128': 'code128',
    'Code 39': 'code39',
    'EAN-8': 'ean8',
    'EAN-13': 'ean13',
    'UPC-A': 'upca',
    'ITF': 'itf',
    'Codabar': 'codabar',
    # Not supported by python-barcode: Code 93, UPC-E, GS1 DataBar
}

ROTATION_DEG = {'0': 0, 'N': 0, '90': 90, 'R': 90, '180': 180, 'I': 180, '270': 270, 'B': 270}
INSTALL_HINT = 'Run: bench setup requirements (or bench pip install python-barcode qrcode ppf.datamatrix), then bench restart.'


def _png_uri(image):
    buf = io.BytesIO()
    image.save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def _barcode_data_uri(value, barcode_type='Code 128', show_text=True):
    try:
        import barcode as barcode_lib
        from barcode.writer import ImageWriter
    except ImportError:
        frappe.throw(_('PDF barcodes need the python-barcode package on the server.') + ' ' + INSTALL_HINT)

    key = BARCODE_TYPE_MAP.get(barcode_type)
    if not key:
        frappe.throw(_('{0} barcodes are not supported for PDF/normal-printer output yet (thermal printing still supports them).').format(barcode_type))
    writer = ImageWriter()
    buf = io.BytesIO()
    try:
        barcode_lib.get(key, str(value), writer=writer).write(buf, options={'write_text': bool(show_text), 'quiet_zone': 1})
    except Exception as e:
        frappe.throw(_('"{0}" is not a valid {1} barcode value: {2}').format(value, barcode_type, e))
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def _gs1_128_data_uri(el, show_text=True):
    try:
        import barcode as barcode_lib
        from barcode.writer import ImageWriter
    except ImportError:
        frappe.throw(_('PDF barcodes need the python-barcode package on the server.') + ' ' + INSTALL_HINT)
    data = ''.join(ai + value for ai, value in el['gs1_parts'])
    buf = io.BytesIO()
    barcode_lib.get('gs1_128', data, writer=ImageWriter()).write(buf, options={'write_text': False, 'quiet_zone': 1})
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def _qr_data_uri(value):
    try:
        import qrcode
    except ImportError:
        frappe.throw(_('PDF QR codes need the qrcode package on the server.') + ' ' + INSTALL_HINT)
    return _png_uri(qrcode.make(str(value), border=0))


def _datamatrix_data_uri(value):
    try:
        from PIL import Image
        from ppf.datamatrix import DataMatrix
    except ImportError:
        frappe.throw(_('PDF DataMatrix codes need the ppf.datamatrix package on the server.') + ' ' + INSTALL_HINT)
    try:
        matrix = DataMatrix(str(value)).matrix
    except Exception as e:
        frappe.throw(_('"{0}" cannot be encoded as a DataMatrix: {1}').format(value, e))
    cell = 8
    size = len(matrix) * cell
    image = Image.new('L', (len(matrix[0]) * cell, size), 255)
    pixels = image.load()
    for r, line in enumerate(matrix):
        for c, on in enumerate(line):
            if on:
                for dy in range(cell):
                    for dx in range(cell):
                        pixels[c * cell + dx, r * cell + dy] = 0
    return _png_uri(image)


def _image_data_uri(image_url):
    from .print_api import file_path_from_url

    path = file_path_from_url(image_url)
    if not path:
        return ''
    ext = (os.path.splitext(path)[1].lstrip('.') or 'png').lower()
    with open(path, 'rb') as f:
        return f'data:image/{ext};base64,' + base64.b64encode(f.read()).decode()


def render_elements_html(template, elements):
    """One <div class="lp-label"> sized in mm, elements absolutely positioned."""
    width, height = flt(template.label_width_mm), flt(template.label_height_mm)
    parts = [f'<div class="lp-label" style="position:relative;width:{width}mm;height:{height}mm;overflow:hidden;background:#fff;color:#000">']
    for el in elements:
        kind = el['type']
        style = f"position:absolute;left:{el['x']}mm;top:{el['y']}mm;"
        deg = ROTATION_DEG.get(str(el.get('rotation') or '0'), 0)
        if deg:
            style += f'-webkit-transform:rotate({deg}deg);transform:rotate({deg}deg);-webkit-transform-origin:left top;transform-origin:left top;'

        if kind == 'Text':
            font_mm = el['font_mm']
            style += f"font-family:'Arial Narrow',Arial,sans-serif;font-weight:bold;font-size:{font_mm * 0.92:.2f}mm;line-height:{font_mm * 1.1:.2f}mm;text-align:{el['align'].lower()};overflow:hidden;"
            if el['w']:
                style += f"width:{el['w']}mm;"
            if el['wrap']:
                style += f"white-space:pre-wrap;word-wrap:break-word;max-height:{font_mm * 1.1 * el['max_lines']:.2f}mm;"
            else:
                style += 'white-space:nowrap;'
            if el['inverse']:
                style += f"background:#000;color:#fff;min-height:{max(el['h'], font_mm):.2f}mm;"
            parts.append(f'<div style="{style}">{frappe.utils.escape_html(el["text"])}</div>')

        elif kind == 'DataMatrix' and el.get('gs1'):
            frappe.throw(_('GS1 DataMatrix is not supported for PDF/normal-printer output yet (thermal printing supports it).'))

        elif kind == 'Barcode':
            if el.get('gs1'):
                # Code 128 with a leading FNC1; python-barcode adds it for 'gs1_128'.
                # Place variable-length identifiers last: no separator is inserted.
                uri = _gs1_128_data_uri(el, el['show_text'])
                parts.append(f"<img src=\"{uri}\" style=\"{style}width:{el['w'] or 30}mm;height:{el['h'] or 12}mm\">")
                continue
            uri = _barcode_data_uri(el['value'], el['barcode_type'], el['show_text'])
            parts.append(f"<img src=\"{uri}\" style=\"{style}width:{el['w'] or 30}mm;height:{el['h'] or 12}mm\">")

        elif kind in ('QR Code', 'DataMatrix'):
            uri = _qr_data_uri(el['value']) if kind == 'QR Code' else _datamatrix_data_uri(el['value'])
            side = el['w'] or 10
            parts.append(f'<img src="{uri}" style="{style}width:{side}mm;height:{side}mm">')

        elif kind == 'Image':
            uri = _image_data_uri(el['image_url'])
            if uri:
                parts.append(f"<img src=\"{uri}\" style=\"{style}max-width:{el['w'] or 20}mm;max-height:{el['h'] or 20}mm\">")

        elif kind == 'Line':
            t = max(el['thickness'] / 8.0, 0.15)
            parts.append(f"<div style=\"{style}width:{max(el['w'], t)}mm;height:{max(el['h'], t)}mm;background:#000\"></div>")

        elif kind == 'Rectangle':
            t = max(el['thickness'] / 8.0, 0.15)
            parts.append(f"<div style=\"{style}width:{el['w'] or 10}mm;height:{el['h'] or 10}mm;border:{t}mm solid #000;box-sizing:border-box\"></div>")

        else:
            frappe.throw(_('{0} is not supported for PDF/normal-printer output yet (thermal printing still supports it).').format(kind))

    parts.append('</div>')
    return ''.join(parts)


def render_label_html(template, parent, row=None, serial_no=None, label_no=1, label_count=1):
    ctx = LabelContext(parent, row, serial_no, label_no, label_count, allocate=True)
    return render_elements_html(template, resolve_template(template, ctx, strict=True))


def render_job_pdf(template, source, rows, all_rows=None):
    return render_jobs_pdf([(template, source, rows, all_rows or rows)])


def render_jobs_pdf(batches, start=1):
    """batches: [(template, source, rows_to_print, all_rows_of_the_job)].

    Labels are laid out by the first template's media settings (a batch is
    printed with one template):
      roll   -- one PDF page per row of the roll (1 label, or N across);
      sheet  -- cols x rows labels per A4 / Letter / custom page, with the
                sheet margins and gaps. `start` (1-based) leaves the first
                positions empty, to use up a partly used sheet.
    """
    from frappe.utils.pdf import get_pdf

    from .layout import media_layout

    labels = []
    for template, source, rows, all_rows in batches:
        all_rows = list(all_rows or rows)
        for row in rows:
            child_row = None
            if template.source_child_table and row.child_row_idx:
                child_row = next(
                    (r for r in (source.get(template.source_child_table) or []) if int(r.idx) == int(row.child_row_idx)),
                    None,
                )
            label_no = all_rows.index(row) + 1 if row in all_rows else 1
            labels.append(render_label_html(template, source, child_row, row.serial_no, label_no, len(all_rows)))

    media = media_layout(batches[0][0])
    per_page = media.cols * media.rows
    skip = min(max(0, int(start or 1) - 1), per_page - 1) if media.kind == 'sheet' else 0
    slots = [None] * skip + labels
    pages = []
    for first in range(0, len(slots), per_page):
        cells = []
        for position, label in enumerate(slots[first:first + per_page]):
            if label is None:
                continue
            left = media.margin_left + (position % media.cols) * (media.w + media.hgap)
            top = media.margin_top + (position // media.cols) * (media.h + media.vgap)
            cells.append(f'<div style="position:absolute;left:{left:.3f}mm;top:{top:.3f}mm;width:{media.w}mm;height:{media.h}mm;overflow:hidden">{label}</div>')
        pages.append(f'<div class="lp-page" style="position:relative;width:{media.page_w:.3f}mm;height:{media.page_h:.3f}mm;overflow:hidden">{"".join(cells)}</div>')

    html = f'''<html><head><meta charset="utf-8"><style>
        @page {{ size: {media.page_w}mm {media.page_h}mm; margin: 0; }}
        * {{ margin: 0; padding: 0; }}
        .lp-page {{ page-break-after: always; page-break-inside: avoid; }}
        .lp-page:last-child {{ page-break-after: auto; }}
    </style></head><body>{"".join(pages)}</body></html>'''
    # wkhtmltopdf ignores CSS @page size and Frappe defaults to A4 with 15mm
    # side margins, so the page size has to be passed as explicit options.
    return get_pdf(html, options={
        'page-size': 'Custom',
        'page-width': f'{media.page_w:.3f}mm',
        'page-height': f'{media.page_h:.3f}mm',
        'margin-top': '0mm', 'margin-bottom': '0mm', 'margin-left': '0mm', 'margin-right': '0mm',
    })
