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
label_printing.PX_PER_MM = 96 / 25.4;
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

// Pixel size of one module in a drawn barcode: the shortest run of
// same-coloured pixels. Every symbology has single-module features (a QR
// or DataMatrix timing pattern, the narrow bars of a 1D code), so the
// shortest run is one module regardless of how the library scaled it.
label_printing.module_pixels = function (canvas, two_d) {
    try {
        const w = canvas.width, h = canvas.height;
        if (!w || !h) return 0;
        const data = canvas.getContext("2d").getImageData(0, 0, w, h).data;
        const dark = (x, y) => { const i = (y * w + x) * 4; return data[i + 3] > 127 && (data[i] + data[i + 1] + data[i + 2]) < 384; };
        let best = Infinity;
        const scan = (length, at) => {
            let run = 1, seen_dark = at(0);
            for (let p = 1; p < length; p++) {
                if (at(p) === at(p - 1)) { run++; continue; }
                // a light run before the first dark pixel is margin, not a module
                if (seen_dark && run < best) best = run;
                seen_dark = true; run = 1;
            }
        };
        if (two_d) {
            for (let y = 0; y < h; y++) scan(w, x => dark(x, y));
            for (let x = 0; x < w; x++) scan(h, y => dark(x, y));
        } else {
            const y = Math.floor(h / 2);
            scan(w, x => dark(x, y));
        }
        return isFinite(best) && best > 0 ? best : 0;
    } catch (e) {
        return 0;
    }
};

// Draws one barcode into `node` at its printed size. Thermal printers size
// a barcode from its data and module width, not from the designer's box:
// 1D codes use 2-dot modules (0.25 mm at 203 dpi); 2D codes use the
// object's scale as dots per module. `px_per_mm` converts to screen.
label_printing.draw_barcode = function (node, el, px_per_mm, on_size) {
    const two_d = label_printing.BWIP_2D[el.type];
    const bcid = two_d || label_printing.BWIP_TYPES[el.barcode_type] || "code128";
    const fail = message => {
        const side = (el.w || 20) * px_per_mm;
        $(node).empty().css({ width: side, height: (two_d ? side : (el.h || 12) * px_per_mm), border: "1px dashed #c0392b", color: "#c0392b", fontSize: "10px", lineHeight: 1.2, overflow: "hidden", padding: "2px", background: "#fff" })
            .text(message).attr("title", message);
    };
    if (el.error) return fail(el.error);
    label_printing.load_barcode_lib().then(lib => {
        if (!lib) return fail(__("Barcode preview unavailable"));
        const canvas = document.createElement("canvas");
        const draw_scale = 3;
        try {
            // `height` sets the bar height of a 1D barcode. It must NOT be given
            // for a 2D code: there it forces the symbol's height and leaves the
            // width alone, which drew QR and DataMatrix codes stretched sideways.
            const options = { bcid, text: String(el.value), scale: draw_scale, includetext: false };
            if (!two_d) options.height = 10;
            lib.toCanvas(canvas, options);
        } catch (e) {
            if (bcid === "databaromni") {
                try { lib.toCanvas(canvas, { bcid: "code128", text: String(el.value), scale: draw_scale, includetext: false, height: 10 }); }
                catch (e2) { return fail(__("Cannot encode: {0}", [String(e2.message || e2)])); }
            } else {
                return fail(__("Not a valid {0} value: {1}", [el.barcode_type || el.type, el.value]));
            }
        }
        // How many modules (smallest squares / narrowest bars) the symbol has.
        // This is measured from the drawn picture rather than assumed from
        // the drawing scale: the barcode library draws 2D codes at twice the
        // pixels per module it uses for 1D codes, which made QR and
        // DataMatrix previews twice their printed size.
        const module_px = label_printing.module_pixels(canvas, !!two_d) || draw_scale;
        const modules_w = canvas.width / module_px, modules_h = canvas.height / module_px;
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
        $(node).css(label_printing.rotation_css(el.rotation, width, height));
        // tell the caller the size the code really prints at (the designer frames it with this)
        if (on_size) on_size({ width_mm: width / px_per_mm, height_mm: height / px_per_mm });
        if (!two_d && el.show_text) {
            $(node).append($('<div style="text-align:center;font-family:Arial,sans-serif;color:#000;white-space:nowrap;line-height:1.15"></div>').css({ fontSize: Math.max(6, 2.4 * px_per_mm) + "px" }).text(el.value));
        }
    });
};

// ---- matching the printer's built-in font on screen -------------------------
// Labels print in the printer's scalable font 0 (a bold condensed
// Helvetica-like face). Screen fonts are wider, so text drawn with them
// overlaps things it does not overlap on paper. The preview therefore draws
// text in a common screen font and squeezes it horizontally so each string
// is as wide as the printer makes it. Widths below are per character, as a
// fraction of the font height -- approximate, but within a few percent.
label_printing.FONT0_WIDTHS = (function () {
    const w = {};
    const set = (chars, value) => chars.split("").forEach(c => { w[c] = value; });
    set("ABCDEFGHKNOPQRSTUVXYZ", 0.55); set("JL", 0.46); set("I", 0.25); set("M", 0.72); set("W", 0.78);
    set("abcdeghknopqsuvxyz", 0.46); set("ijl", 0.22); set("frt", 0.29); set("m", 0.70); set("w", 0.66);
    set("0123456789", 0.46);
    set(" ", 0.23); set(".,:;'!|", 0.23); set("-", 0.28); set("/\\()[]", 0.28); set("\"*", 0.36);
    set("#$&%@+=<>?_", 0.52);
    return w;
})();
label_printing.font0_width = function (text) {
    let total = 0;
    for (const ch of String(text)) total += label_printing.FONT0_WIDTHS[ch] || 0.5;
    return total; // in font heights
};
label_printing.SCREEN_FONT = 'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", sans-serif';
label_printing._measure = function (text, px) {
    const c = label_printing._measure_ctx || (label_printing._measure_ctx = document.createElement("canvas").getContext("2d"));
    c.font = `700 ${px}px ${label_printing.SCREEN_FONT}`;
    return c.measureText(text).width;
};
// Horizontal squeeze that makes `text` as wide on screen as font 0 prints it.
label_printing.font0_squeeze = function (text) {
    const sample = (text && String(text).trim()) ? String(text) : "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789";
    const natural = label_printing._measure(sample, 100) / 100;
    if (!natural) return 1;
    return Math.max(0.35, Math.min(1.4, label_printing.font0_width(sample) / natural));
};

// A printer rotates a field inside the box that starts at its origin; CSS
// rotates around the corner and swings the content away from it. This puts
// a rotated w x h box back where the printer puts it.
label_printing.rotation_css = function (rotation, w, h) {
    const deg = { "90": 90, "180": 180, "270": 270 }[String(rotation)] || 0;
    if (!deg) return {};
    const move = deg === 90 ? `translate(${h}px,0)` : (deg === 180 ? `translate(${w}px,${h}px)` : `translate(0,${w}px)`);
    return { transform: `${move} rotate(${deg}deg)`, transformOrigin: "0 0" };
};

// One element as a positioned DOM node. Coordinates in mm * px_per_mm.
label_printing.element_node = function (el, px_per_mm, on_size) {
    const s = px_per_mm;
    const $n = $('<div class="lp-el"></div>').toggleClass("lp-part", !!el.part).attr("data-i", el.i).css({ position: "absolute", left: el.x * s, top: el.y * s, color: "#000", boxSizing: "border-box" });

    if (el.type === "Text") {
        // Font height on screen = the printed character height; lines are
        // spaced by exactly one font height, as the printer spaces them.
        const fpx = (el.font_mm || 3.5) * s;
        const text = el.text == null ? "" : String(el.text);
        const lines = el.wrap ? Math.max(1, el.max_lines || 1) : 1;
        // one squeeze per string keeps single lines exact; wrapped text uses the average
        const k = label_printing.font0_squeeze(el.wrap ? "" : text);
        const box_w = el.w ? el.w * s : label_printing._measure(text, fpx) * k;
        const box_h = el.wrap ? fpx * lines : fpx;
        const $t = $("<div></div>").css({
            fontFamily: label_printing.SCREEN_FONT, fontWeight: 700, fontSize: fpx + "px", lineHeight: fpx + "px",
            // the inner box is wider by 1/k, so that after the squeeze it is exactly the object's width
            // and wrapping / centring happen at the width the printer wraps and centres at
            width: (box_w / k) + "px", transform: `scaleX(${k})`, transformOrigin: "0 0",
            textAlign: (el.align || "Left").toLowerCase(),
            whiteSpace: el.wrap ? "pre-wrap" : "nowrap", wordBreak: el.wrap ? "break-word" : "normal",
        }).text(text);
        if (el.wrap) $t.css({ maxHeight: box_h + "px", overflow: "hidden" });
        $n.css({ width: box_w, height: box_h }).append($t);
        if (el.inverse) $n.css({ background: "#000", color: "#fff", height: Math.max((el.h || 0) * s, box_h) });
        $n.css(label_printing.rotation_css(el.rotation, box_w, box_h));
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
        label_printing.draw_barcode($n.get(0), el, s, on_size);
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
    // 96 CSS px per inch = 3.78 px per mm is "actual size" on a normal screen
    return { $canvas, px_per_mm: s, percent: Math.round(s / label_printing.PX_PER_MM * 100) };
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
