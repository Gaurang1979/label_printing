"""Dependency-light ZPL-II helpers for Zebra printers."""


def esc(value):
    value = "" if value is None else str(value)
    return value.replace("^", " ").replace("~", " ")


def mm_to_dots(mm, dpi=203):
    return round(float(mm or 0) * float(dpi) / 25.4)


ROTATION = {"N":"N","0":"N","R":"R","90":"R","I":"I","180":"I","B":"B","270":"B"}


def text(x, y, value, height=28, font="0", rotation="0", alignment="Left", dpi=203,
         width_mm=0, box_height_mm=0, wrap=False, max_lines=1, inverse=False):
    """One text object. `height` is the font height in dots at 203 dpi and is
    scaled to the printer's dpi, so the same template prints the same
    physical size on a 203 and a 300 dpi printer.

    A field block (^FB) is used when the text wraps or is centred / right
    aligned inside its box -- plain ^FD has no notion of a box, which is
    why alignment used to be ignored."""
    r = ROTATION.get(str(rotation), "N")
    h = max(8, round(int(height) * float(dpi) / 203))
    origin = f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}"
    out = ""
    if inverse and width_mm:
        box_w, box_h = mm_to_dots(width_mm, dpi), max(h, mm_to_dots(box_height_mm, dpi))
        out += f"{origin}^GB{box_w},{box_h},{min(box_w, box_h)}^FS"
    value = esc(value)
    justify = {"Left": "L", "Center": "C", "Right": "R"}.get(alignment or "Left", "L")
    if (wrap or justify != "L") and width_mm:
        # inside ^FB: \& is a line break and \\ a literal backslash
        value = value.replace("\\", "\\\\").replace("\n", "\\&")
        if justify != "L":
            value += "\\&"  # without a trailing break the last line is not justified
        block = f"^FB{mm_to_dots(width_mm,dpi)},{max(1,int(max_lines or 1))},0,{justify},0"
    else:
        value = value.replace("\n", " ")
        block = ""
    return out + f"{origin}^A{font}{r},{h},{h}{block}{'^FR' if inverse else ''}^FD{value}^FS"


def datamatrix(x,y,value,width=10,rotation="0",scale=5,dpi=203):
    rotation={"N":"N","0":"N","R":"R","90":"R","I":"I","180":"I","B":"B","270":"B"}.get(str(rotation),"N")
    return f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}^BX{rotation},{max(1,int(scale))},200^FD{esc(value)}^FS"


def qr(x,y,value,width=10,rotation="0",magnification=4,dpi=203):
    rotation={"N":"N","0":"N","R":"R","90":"R","I":"I","180":"I","B":"B","270":"B"}.get(str(rotation),"N")
    return f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}^BQN,2,{min(10,max(1,int(magnification)))}^FDLA,{esc(value)}^FS"


def barcode(x,y,value,barcode_type="Code 128",height=12,rotation="0",show_text=True,dpi=203):
    r={"N":"N","0":"N","R":"R","90":"R","I":"I","180":"I","B":"B","270":"B"}.get(str(rotation),"N")
    h=max(20,mm_to_dots(height,dpi))
    commands={
      "Code 128":f"^BC{r},{h},{'Y' if show_text else 'N'},N,N",
      "Code 39":f"^B3{r},N,{h},{'Y' if show_text else 'N'},N",
      "Code 93":f"^BA{r},{h},{'Y' if show_text else 'N'},N,N",
      "EAN-8":f"^B8{r},{h},{'Y' if show_text else 'N'},N,N",
      "EAN-13":f"^BE{r},{h},{'Y' if show_text else 'N'},N",
      "UPC-A":f"^BU{r},{h},{'Y' if show_text else 'N'},N",
      "UPC-E":f"^B9{r},{h},{'Y' if show_text else 'N'},N",
      "Codabar":f"^BK{r},N,{h},{'Y' if show_text else 'N'},N",
      "GS1-128":f"^BC{r},{h},{'Y' if show_text else 'N'},N,N",
      "ITF":f"^B2{r},{h},{'Y' if show_text else 'N'},N,N",
      "GS1 DataBar":f"^BR{r},1,2,2,{h}"
    }
    command=commands.get(barcode_type,commands["Code 128"])
    return f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}{command}^FD{esc(value)}^FS"


def pdf417(x,y,value,width=10,height=18,rotation="0",dpi=203):
    r={"0":"N","90":"R","180":"I","270":"B"}.get(str(rotation),"N")
    return f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}^B7{r},{mm_to_dots(height,dpi)},10,5,2^FD{esc(value)}^FS"


def aztec(x,y,value,rotation="0",magnification=3,dpi=203):
    r={"0":"N","90":"R","180":"I","270":"B"}.get(str(rotation),"N")
    return f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}^B0{r},{max(1,int(magnification))}^FD{esc(value)}^FS"


def line(x,y,width,height=0,thickness=2,dpi=203):
    return f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}^GB{mm_to_dots(width,dpi)},{mm_to_dots(height,dpi)},{max(1,int(thickness))}^FS"


def rectangle(x,y,width,height,thickness=2,dpi=203):
    return line(x,y,width,height,thickness,dpi)


def graphic(x,y,width_px,height_px,data_hex,bytes_per_row,dpi=203):
    total=bytes_per_row*height_px
    return f"^FO{mm_to_dots(x,dpi)},{mm_to_dots(y,dpi)}^GFA,{total},{total},{bytes_per_row},{data_hex}^FS"


ERPNEXT_SETTINGS = "ERPNext settings"


def label_start(width_mm, height_mm, dpi=203, printer=None, media_type=None, print_method=None):
    """Opening of a label format.

    Always sent: label width / length (^PW ^LL), label home and the fine
    position offsets the user entered (they are zero unless set), and the
    character set.

    Darkness, speed, media sensing and print method are a different matter:
    they depend on the label stock and ribbon loaded in that printer and are
    normally tuned on the printer itself (calibration, driver, front panel).
    They are sent only when the printer record says **ERPNext settings**;
    otherwise the printer keeps its own. Forcing a darkness that is too low
    for the stock prints labels that look blank."""
    commands = ["^XA", f"^PW{mm_to_dots(width_mm,dpi)}", f"^LL{mm_to_dots(height_mm,dpi)}"]
    if printer:
        commands.append(f"^LH{int(printer.label_home_x or 0)},{int(printer.label_home_y or 0)}")
        if (printer.get("settings_source") or "") == ERPNEXT_SETTINGS:
            # ^MN: how the printer finds the start of each label
            tracking = {"Gap / Notch": "Y", "Black Mark": "M", "Continuous": "N"}.get(media_type or "")
            if tracking: commands.append(f"^MN{tracking}")
            # ^MT: direct thermal (no ribbon) or thermal transfer (ribbon)
            method = {"Direct Thermal": "D", "Thermal Transfer": "T"}.get(print_method or printer.get("print_method") or "")
            if method: commands.append(f"^MT{method}")
            # ~SD is absolute darkness, 00-30
            if printer.darkness is not None: commands.append(f"~SD{min(30,max(0,int(printer.darkness))):02d}")
            if printer.print_speed: commands.append(f"^PR{int(printer.print_speed)}")
        if printer.tear_offset: commands.append("~TA{}{:03d}".format("-" if int(printer.tear_offset)<0 else "", min(120,abs(int(printer.tear_offset)))))
        if printer.horizontal_offset: commands.append(f"^LS{int(printer.horizontal_offset)}")
        if printer.vertical_offset: commands.append(f"^LT{int(printer.vertical_offset)}")
        if printer.codepage not in (None, ""): commands.append(f"^CI{esc(printer.codepage)}")
    return "".join(commands)


def label_end(copies=1):
    return f"^PQ{max(1,int(copies))}^XZ"
