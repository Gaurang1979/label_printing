frappe.provide("label_printing");

// On-screen label renderer shared by the designer canvas and the Print
// Label page. It draws the resolved elements returned by
// label_printing.print_api.preview_layout (see layout.py) -- the same list
// the ZPL / TSPL / PDF outputs are built from -- so the preview shows what
// prints. Barcodes are drawn in the browser by the bundled open-source
// bwip-js library (public/js/lib), loaded only when a label is shown; no
// label data leaves the site.

label_printing.BWIP_TYPES = {
    "Code 128": "code128", "GS1-128": "code128", "Code 39": "code39", "Code 93": "code93",
    "EAN-8": "ean8", "EAN-13": "ean13", "UPC-A": "upca", "UPC-E": "upce",
    "ITF": "interleaved2of5", "Codabar": "rationalizedCodabar", "GS1 DataBar": "databaromni",
    "MSI": "msi", "Pharmacode": "pharmacode",
};
label_printing.BWIP_2D = { "QR Code": "qrcode", "DataMatrix": "datamatrix", "PDF417": "pdf417", "Aztec": "azteccode" };

label_printing.load_barcode_lib = function () {
    if (!label_printing._barcode_lib) {
        label_printing._barcode_lib = new Promise(resolve => {
            if (window.bwipjs) return resolve(window.bwipjs);
            frappe.require("/assets/label_printing/js/lib/bwip-js-min.js", () => resolve(window.bwipjs || null));
        }).catch(() => null);
    }
    return label_printing._barcode_lib;
};

// Draws one barcode into `node` at its printed size. Thermal printers size
// a barcode from its data and module width, not from the designer's box:
// 1D codes use 2-dot modules (0.25 mm at 203 dpi); 2D codes use the
// object's scale as dots per module. `px_per_mm` converts to screen.
label_printing.draw_barcode = function (node, el, px_per_mm) {
    const two_d = label_printing.BWIP_2D[el.type];
    // GS1 symbols take the bracketed element string and check it again.
    const bcid = el.gs1 ? (el.type === "DataMatrix" ? "gs1datamatrix" : "gs1-128") : (two_d || label_printing.BWIP_TYPES[el.barcode_type] || "code128");
    const fail = message => {
        const side = (el.w || 20) * px_per_mm;
        $(node).empty().css({ width: side, height: (two_d ? side : (el.h || 12) * px_per_mm), border: "1px dashed #c0392b", color: "#c0392b", fontSize: "10px", lineHeight: 1.2, overflow: "hidden", padding: "2px", background: "#fff" })
            .text(message).attr("title", message);
    };
    if (el.error) return fail(el.error); // e.g. a GTIN with a wrong check digit: will not print
    label_printing.load_barcode_lib().then(lib => {
        if (!lib) return fail(__("Barcode preview unavailable"));
        const canvas = document.createElement("canvas");
        const draw_scale = 3;
        try {
            lib.toCanvas(canvas, { bcid, text: String(el.value), scale: draw_scale, includetext: false, height: 10 });
        } catch (e) {
            if (bcid === "databaromni") {
                try { lib.toCanvas(canvas, { bcid: "code128", text: String(el.value), scale: draw_scale, includetext: false, height: 10 }); }
                catch (e2) { return fail(__("Cannot encode: {0}", [String(e2.message || e2)])); }
            } else {
                return fail(__("Not a valid {0} value: {1}", [el.barcode_type || el.type, el.value]));
            }
        }
        const modules_w = canvas.width / draw_scale, modules_h = canvas.height / draw_scale;
        let width, height;
        if (el.type === "PDF417") {
            width = (el.w || 30) * px_per_mm; height = (el.h || 18) * px_per_mm;
        } else if (two_d) {
            const module_mm = (el.scale || (el.type === "DataMatrix" ? 5 : 4)) / 8;
            width = modules_w * module_mm * px_per_mm; height = modules_h * module_mm * px_per_mm;
        } else {
            width = modules_w * 0.25 * px_per_mm; height = (el.h || 12) * px_per_mm;
        }
        $(canvas).css({ width, height, display: "block", imageRendering: "pixelated" });
        $(node).empty().css({ width, border: "", padding: "", background: "" }).append(canvas);
        if (!two_d && el.show_text) {
            $(node).append($('<div style="text-align:center;font-family:Arial,sans-serif;color:#000;white-space:nowrap;line-height:1.15"></div>').css({ fontSize: Math.max(6, 2.4 * px_per_mm) + "px" }).text(el.value));
        }
    });
};

// One element as a positioned DOM node. Coordinates in mm * px_per_mm.
label_printing.element_node = function (el, px_per_mm) {
    const s = px_per_mm;
    const $n = $('<div class="lp-el"></div>').toggleClass("lp-part", !!el.part).attr("data-i", el.i).css({ position: "absolute", left: el.x * s, top: el.y * s, color: "#000", boxSizing: "border-box" });
    const deg = { "90": 90, "180": 180, "270": 270 }[String(el.rotation)] || 0;
    if (deg) $n.css({ transform: `rotate(${deg}deg)`, transformOrigin: "left top" });

    if (el.type === "Text") {
        const font_mm = el.font_mm || 3.5;
        $n.css({
            fontFamily: '"Arial Narrow","Helvetica Neue",Arial,sans-serif', fontWeight: 700, fontStretch: "condensed",
            fontSize: (font_mm * 0.92 * s) + "px", lineHeight: (font_mm * 1.1 * s) + "px",
            textAlign: (el.align || "Left").toLowerCase(), whiteSpace: el.wrap ? "pre-wrap" : "nowrap", wordBreak: el.wrap ? "break-word" : "normal",
        });
        if (el.w) $n.css("width", el.w * s);
        if (el.wrap) $n.css({ maxHeight: (font_mm * 1.1 * (el.max_lines || 1) * s) + "px", overflow: "hidden" });
        if (el.inverse) $n.css({ background: "#000", color: "#fff", minHeight: Math.max(el.h || 0, font_mm) * s });
        $n.text(el.text == null ? "" : el.text);
    } else if (el.type === "Line") {
        const t = Math.max((el.thickness || 2) / 8, 0.15);
        $n.css({ width: Math.max(el.w || 0, t) * s, height: Math.max(el.h || 0, t) * s, background: "#000" });
    } else if (el.type === "Rectangle") {
        const t = Math.max((el.thickness || 2) / 8, 0.15);
        $n.css({ width: (el.w || 10) * s, height: (el.h || 10) * s, border: Math.max(1, t * s) + "px solid #000" });
    } else if (el.type === "Image") {
        const w = (el.w || 20) * s, h = (el.h || 20) * s;
        $n.css({ width: w, height: h, display: "flex", alignItems: "center", justifyContent: "center" });
        if (el.image_url) $n.append($("<img>").attr("src", el.image_url).css({ maxWidth: "100%", maxHeight: "100%", filter: "grayscale(1) contrast(1.6)" }));
        else $n.css({ border: "1px dashed #888", fontSize: "10px", color: "#666" }).text(__("Image / Logo"));
    } else {
        label_printing.draw_barcode($n.get(0), el, s);
    }
    return $n;
};

// Full label into $container. layout = {width, height, elements}. Returns
// the canvas element (jQuery) and the scale used.
label_printing.draw_label = function ($container, layout, opts) {
    opts = opts || {};
    const w = flt(layout.width) || 50, h = flt(layout.height) || 30;
    const s = opts.px_per_mm || Math.max(1, Math.min((opts.max_width || 360) / w, (opts.max_height || 280) / h, 8));
    const $canvas = $('<div class="lp-label-canvas"></div>').css({ position: "relative", width: w * s, height: h * s, background: "#fff", overflow: "hidden", boxShadow: "0 1px 4px rgba(0,0,0,.2)", flex: "none" });
    (layout.elements || []).forEach(el => $canvas.append(label_printing.element_node(el, s)));
    $container.empty().append($canvas);
    return { $canvas, px_per_mm: s };
};

// Fetches the resolved layout for a saved template (by name) or an unsaved
// form doc (object) against an optional real document.
label_printing.fetch_layout = function (template, source) {
    source = source || {};
    return frappe.call({
        method: "label_printing.print_api.preview_layout",
        args: {
            template: typeof template === "string" ? template : JSON.stringify(template),
            source_doctype: source.doctype || null, source_name: source.name || null,
            child_row_idx: source.row_idx || null, serial_no: source.serial_no || null,
            label_no: source.label_no || 1, label_count: source.label_count || 1,
        },
    }).then(r => r.message);
};
