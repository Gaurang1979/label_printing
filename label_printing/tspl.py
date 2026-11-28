"""TSPL / TSPL2 output for TSC label printers.

Built from the same resolved elements as the ZPL output (see layout.py).
Not yet supported here: images, PDF417 rotation, Aztec. Coordinates are in
dots; text uses the printer's scalable font "0", sized in points.
"""
from frappe.utils import cint, flt


def dots(mm, dpi):
    return round(flt(mm) * float(dpi) / 25.4)


def quote(value):
    # TSPL escapes: \["] for a double quote, \[L] for a line feed (line break inside BLOCK)
    return '"' + str(value if value is not None else '').replace('"', '\\["]').replace('\n', '\\[L]') + '"'


BARCODE_TYPES = {
    'Code 128': '128', 'GS1-128': 'EAN128', 'Code 39': '39', 'Code 93': '93',
    'EAN-8': 'EAN8', 'EAN-13': 'EAN13', 'UPC-A': 'UPCA', 'UPC-E': 'UPCE',
    'ITF': '25', 'Codabar': 'CODA',
}


def render(template, elements, printer):
    dpi = cint(printer.get('dpi')) or 203
    width, height = flt(template.get('label_width_mm')), flt(template.get('label_height_mm'))
    media = template.get('media_type') or 'Gap / Notch'
    out = [f'SIZE {width:g} mm,{height:g} mm']
    if media == 'Continuous':
        out.append('GAP 0 mm,0 mm')
    elif media == 'Black Mark':
        out.append('BLINE 2 mm,0 mm')
    else:
        out.append(f"GAP {flt(template.get('vertical_gap_mm')) or 2:g} mm,0 mm")
    if printer.get('darkness') is not None:
        out.append(f"DENSITY {min(15, max(0, round(cint(printer.get('darkness')) / 2)))}")  # 0-30 scale -> TSPL 0-15
    if printer.get('print_speed'):
        out.append(f"SPEED {cint(printer.get('print_speed'))}")
    out.append(f"REFERENCE {cint(printer.get('label_home_x'))},{cint(printer.get('label_home_y'))}")
    out.append('CODEPAGE UTF-8')
    out.append('CLS')

    for el in elements:
        x, y = dots(el['x'], dpi), dots(el['y'], dpi)
        rotation = cint(el.get('rotation'))
        kind = el['type']
        if kind == 'Text':
            points = max(4, round(el['font_mm'] / 25.4 * 72))
            if el.get('wrap') or el.get('align') != 'Left':
                w = dots(el['w'], dpi)
                h = max(dots(el['h'], dpi), dots(el['font_mm'] * 1.2 * el.get('max_lines', 1), dpi))
                align = {'Left': 1, 'Center': 2, 'Right': 3}.get(el.get('align'), 1)
                out.append(f'BLOCK {x},{y},{w},{h},"0",{rotation},{points},{points},0,{align},{quote(el["text"])}')
            else:
                out.append(f'TEXT {x},{y},"0",{rotation},{points},{points},{quote(el["text"])}')
            if el.get('inverse') and el['w']:
                out.append(f"REVERSE {x},{y},{dots(el['w'], dpi)},{max(dots(el['h'], dpi), dots(el['font_mm'], dpi))}")
        elif kind == 'Barcode' and el.get('gs1'):
            # EAN128 takes the element string without brackets; variable-length
            # identifiers should be placed last (no separator is inserted here).
            data = ''.join(ai + value for ai, value in el['gs1_parts'])
            out.append(f"BARCODE {x},{y},\"EAN128\",{max(20, dots(el['h'] or 12, dpi))},{1 if el.get('show_text') else 0},{rotation},2,4,{quote(data)}")
        elif kind == 'Barcode':
            code = BARCODE_TYPES.get(el.get('barcode_type'), '128')
            out.append(f"BARCODE {x},{y},\"{code}\",{max(20, dots(el['h'] or 12, dpi))},{1 if el.get('show_text') else 0},{rotation},2,4,{quote(el['value'])}")
        elif kind == 'QR Code':
            out.append(f"QRCODE {x},{y},L,{min(10, max(1, el.get('scale') or 4))},A,{rotation},{quote(el['value'])}")
        elif kind == 'DataMatrix':
            side = dots(el['w'] or 10, dpi)
            out.append(f"DMATRIX {x},{y},{side},{side},x{min(10, max(1, el.get('scale') or 5))},{quote(el['value'])}")
        elif kind == 'PDF417':
            out.append(f"PDF417 {x},{y},{dots(el['w'] or 30, dpi)},{dots(el['h'] or 18, dpi)},{rotation},{quote(el['value'])}")
        elif kind == 'Line':
            thickness = max(1, round(el.get('thickness', 2) * dpi / 203))
            out.append(f"BAR {x},{y},{max(thickness, dots(el['w'], dpi))},{max(thickness, dots(el['h'], dpi))}")
        elif kind == 'Rectangle':
            thickness = max(1, round(el.get('thickness', 2) * dpi / 203))
            out.append(f"BOX {x},{y},{x + dots(el['w'], dpi)},{y + dots(el['h'], dpi)},{thickness}")
    out.append('PRINT 1,1')
    return '\r\n'.join(out) + '\r\n'
