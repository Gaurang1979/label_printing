frappe.provide("label_printing"); // each file may load first; never assume another one created the namespace
// Label Designer -- mounted inline in the Label Template form's Design tab.
// Reads/writes the live frm.doc in place; the form's own Save persists it.
//
// The canvas is a true preview: content is resolved on the server against
// a real sample document (label_printing.print_api.preview_layout) and
// drawn by label_render.js, the same renderer the Print Label page uses.
frappe.provide("label_printing");

label_printing.OBJECT_PALETTE = [
    { type: 'Text', label: 'Text' },
    { type: 'Barcode', label: 'Barcode' },
    { type: 'QR Code', label: 'QR Code' },
    { type: 'DataMatrix', label: 'DataMatrix' },
    { type: 'PDF417', label: 'PDF417' },
    { type: 'Aztec', label: 'Aztec' },
    { type: 'Image', label: 'Image / Logo' },
    { type: 'Line', label: 'Line' },
    { type: 'Rectangle', label: 'Box' },
    { type: 'Table', label: 'Item Table' },
    { type: 'Text', label: 'Counter', preset: { content: 'Carton {label_no} of {label_count}', width_mm: 45 } },
    { type: 'Text', label: 'Date', preset: { content: '{today}', width_mm: 25 } },
];
label_printing.BARCODE_TYPES = ['Code 128', 'Code 39', 'Code 93', 'EAN-8', 'EAN-13', 'UPC-A', 'UPC-E', 'ITF', 'Codabar'];
label_printing.SPECIAL_FIELDS = [
    { value: 'label_no', label: 'Label number (1, 2, 3...)' },
    { value: 'label_count', label: 'Labels in this print' },
    { value: 'label_id', label: 'Label identity (serial / document)' },
    { value: 'today', label: "Today's date" },
    { value: 'now', label: 'Date and time now' },
    { value: 'user', label: 'Printed by' },
];
label_printing.FORMATS = [
    { value: '', label: 'No format' },
    { value: 'upper', label: 'UPPER CASE' },
    { value: 'date:dd-MM-yyyy', label: 'Date 31-12-2026' },
    { value: 'date:dd MMM yyyy', label: 'Date 31 Dec 2026' },
    { value: 'number:0', label: 'Number, no decimals' },
    { value: 'number:2', label: 'Number, 2 decimals' },
    { value: 'currency', label: 'Currency' },
    { value: 'line:1', label: 'First line only' },
    { value: 'trim:20', label: 'First 20 characters' },
];

label_printing.ensure_designer_styles = function () {
    if (document.getElementById('label-printing-designer-styles')) return;
    const style = document.createElement('style');
    style.id = 'label-printing-designer-styles';
    style.textContent = `
/* The designer lives inside the form's main column, next to the form sidebar: it must never be wider than that column. */
.lp-designer{display:flex;flex-direction:column;gap:8px;position:relative;width:100%;max-width:100%;min-width:0;box-sizing:border-box;outline:none}
.lp-toolbar{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.lp-toolbar .lp-sep{width:1px;height:22px;background:var(--border-color);margin:0 4px}
.lp-toolbar .lp-grow{flex:1}
.lp-toolbar .btn.on{background:var(--control-bg);border-color:var(--primary-color);color:var(--primary-color)}
.lp-zoom{font-size:12px;min-width:42px;text-align:center;color:var(--text-muted)}
.lp-sample{position:relative}
.lp-sample input{width:190px;max-width:100%;padding:4px 8px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg);font-size:12px}
.lp-properties .lp-field{position:relative}
.lp-sample-results,.lp-picker{position:absolute;z-index:60;background:var(--card-bg);border:1px solid var(--border-color);border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.18);max-height:280px;overflow:auto}
.lp-sample-results{right:0;top:100%;width:300px}
.lp-pick-row{padding:6px 10px;font-size:12px;cursor:pointer;display:flex;gap:6px;align-items:center}
.lp-pick-row:hover{background:var(--control-bg)}
.lp-pick-row .lp-pick-code{color:var(--text-muted);font-size:11px;margin-left:auto;white-space:nowrap}
.lp-pick-group{padding:6px 10px 2px;font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase}
.lp-palette{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--border-color);border-radius:6px;background:var(--card-bg)}
.lp-palette-label{font-size:11px;font-weight:600;color:var(--text-muted);margin-right:4px}
/* Panels wrap instead of overflowing: on a narrow column Properties drops below the label. */
.lp-work{display:flex;flex-wrap:wrap;gap:8px;align-items:stretch;min-width:0}
.lp-objects{flex:0 0 170px;max-height:520px}
.lp-stage{flex:1 1 340px;min-width:260px;height:520px}
.lp-props{flex:1 1 250px;min-width:230px;max-height:520px}
.lp-panel{border:1px solid var(--border-color);border-radius:6px;background:var(--card-bg);overflow:hidden;min-height:0;min-width:0;display:flex;flex-direction:column}
.lp-head{padding:8px 10px;border-bottom:1px solid var(--border-color);font-weight:600;font-size:12px;display:flex;align-items:center;gap:8px}
.lp-head .lp-note{font-weight:400;color:var(--text-muted);margin-left:auto;font-size:11px}
.lp-body{padding:8px;overflow:auto;flex:1;position:relative}
.lp-canvas-wrap{flex:1;overflow:auto;background:var(--subtle-fg);padding:30px 30px 30px 36px;position:relative}
.lp-canvas-outer{position:relative;display:inline-block}
.lp-ruler-x{position:absolute;left:0;top:-20px;height:16px;overflow:hidden}
.lp-ruler-y{position:absolute;left:-22px;top:0;width:18px;overflow:hidden}
.lp-ruler-tick{position:absolute;font-size:8px;color:var(--text-muted);border-left:1px solid var(--gray-400,#aaa);padding-left:2px;height:100%}
.lp-ruler-y .lp-ruler-tick{border-left:none;border-top:1px solid var(--gray-400,#aaa);width:100%;height:auto;padding:0}
.lp-canvas{position:relative;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.2);touch-action:none;overflow:visible}
.lp-canvas.lp-grid{background-image:linear-gradient(#e6e6e6 1px,transparent 1px),linear-gradient(90deg,#e6e6e6 1px,transparent 1px)}
.lp-margin-guide{position:absolute;border:1px dashed rgba(220,50,50,.65);pointer-events:none;z-index:500}
.lp-guide{position:absolute;background:#e83e8c;pointer-events:none;z-index:600}
.lp-box{position:absolute;box-sizing:border-box;cursor:move;touch-action:none;user-select:none;outline:1px dashed transparent}
.lp-box:hover{outline-color:#9aa}
.lp-box.selected{outline:1.5px solid var(--primary-color)}
.lp-box.locked{cursor:not-allowed}
.lp-box.lp-ghost{opacity:.35}
.lp-box .lp-el{pointer-events:none}
.lp-box .lp-el:not(.lp-part){position:static !important;left:auto !important;top:auto !important}
.lp-handle{position:absolute;width:8px;height:8px;background:#fff;border:1.5px solid var(--primary-color);border-radius:2px;z-index:700;display:none}
.lp-box.selected.single .lp-handle{display:block}
.lp-handle.nw{left:-5px;top:-5px;cursor:nwse-resize}.lp-handle.ne{right:-5px;top:-5px;cursor:nesw-resize}
.lp-handle.sw{left:-5px;bottom:-5px;cursor:nesw-resize}.lp-handle.se{right:-5px;bottom:-5px;cursor:nwse-resize}
.lp-handle.e{right:-5px;top:calc(50% - 4px);cursor:ew-resize}.lp-handle.w{left:-5px;top:calc(50% - 4px);cursor:ew-resize}
.lp-handle.n{top:-5px;left:calc(50% - 4px);cursor:ns-resize}.lp-handle.s{bottom:-5px;left:calc(50% - 4px);cursor:ns-resize}
.lp-field{margin-bottom:8px}
.lp-field>label{display:block;font-size:11px;color:var(--text-muted);margin-bottom:2px}
.lp-field input[type=text],.lp-field input[type=number],.lp-field select,.lp-field textarea{width:100%;padding:5px 7px;border:1px solid var(--border-color);border-radius:4px;background:var(--control-bg);color:var(--text-color);font-size:12px}
.lp-field textarea{min-height:58px;resize:vertical;font-family:inherit}
.lp-check{display:flex;align-items:center;gap:6px;font-size:12px;margin:0 0 5px}
.lp-g2{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.lp-g4{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}
.lp-sec{font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin:12px 0 6px;border-top:1px solid var(--border-color);padding-top:8px}
.lp-layer-row{padding:6px 8px;border-radius:4px;cursor:pointer;font-size:12px;display:flex;gap:6px;align-items:center;white-space:nowrap;overflow:hidden}
.lp-layer-row:hover{background:var(--control-bg)}
.lp-layer-row.selected{background:var(--control-bg);font-weight:600;box-shadow:inset 2px 0 0 var(--primary-color)}
.lp-layer-row .lp-layer-type{font-size:10px;color:var(--text-muted);min-width:44px}
.lp-layer-row .lp-layer-text{overflow:hidden;text-overflow:ellipsis}
.lp-muted{font-size:11px;color:var(--text-muted)}
.lp-status{font-size:11px;color:var(--text-muted);padding:0 4px}
.lp-status.err{color:var(--red-600,#c0392b)}
    `;
    document.head.appendChild(style);
};

label_printing.mount_designer = function ($container, opts) {
    opts = opts || {};
    label_printing.ensure_designer_styles();
    const ns = opts.ns || 'label_printing_designer';
    const icon = (name) => frappe.utils.icon(name, 'sm');

    $container.html(`
<div class="lp-designer" tabindex="0">
  <div class="lp-toolbar">
    <button class="btn btn-xs btn-default lp-undo" title="${__('Undo')} (Ctrl+Z)">↶</button>
    <button class="btn btn-xs btn-default lp-redo" title="${__('Redo')} (Ctrl+Y)">↷</button>
    <span class="lp-sep"></span>
    <button class="btn btn-xs btn-default lp-align" data-a="left" title="${__('Align left')}">⇤</button>
    <button class="btn btn-xs btn-default lp-align" data-a="hcenter" title="${__('Centre horizontally')}">↔</button>
    <button class="btn btn-xs btn-default lp-align" data-a="right" title="${__('Align right')}">⇥</button>
    <button class="btn btn-xs btn-default lp-align" data-a="top" title="${__('Align top')}">⤒</button>
    <button class="btn btn-xs btn-default lp-align" data-a="vcenter" title="${__('Centre vertically')}">↕</button>
    <button class="btn btn-xs btn-default lp-align" data-a="bottom" title="${__('Align bottom')}">⤓</button>
    <button class="btn btn-xs btn-default lp-align" data-a="hdist" title="${__('Space evenly across (3 or more objects)')}">⋯</button>
    <button class="btn btn-xs btn-default lp-align" data-a="vdist" title="${__('Space evenly down (3 or more objects)')}">⋮</button>
    <span class="lp-sep"></span>
    <button class="btn btn-xs btn-default lp-grid-btn on">${__('Grid')}</button>
    <button class="btn btn-xs btn-default lp-snap on">${__('Snap')}</button>
    <button class="btn btn-xs btn-default lp-zoom-out">−</button><span class="lp-zoom">100%</span><button class="btn btn-xs btn-default lp-zoom-in">+</button>
    <button class="btn btn-xs btn-default lp-fit">${__('Fit')}</button>
    <button class="btn btn-xs btn-default lp-actual" title="${__('Actual size on a normal screen')}">1:1</button>
    <span class="lp-grow"></span>
    <span class="lp-status"></span>
    <div class="lp-sample">
      <input type="text" class="lp-sample-input" placeholder="${__('Preview with a document...')}">
      <div class="lp-sample-results" style="display:none"></div>
    </div>
    <button class="btn btn-xs btn-default lp-code">${__('Printer Code')}</button>
    <button class="btn btn-xs btn-primary lp-test">${__('Test Print')}</button>
  </div>
  <div class="lp-palette"><span class="lp-palette-label">${__('Add')}</span></div>
  <div class="lp-work">
    <div class="lp-panel lp-objects"><div class="lp-head">${__('Objects')}</div><div class="lp-body lp-left"></div></div>
    <div class="lp-panel lp-stage"><div class="lp-head">${__('Label')}<span class="lp-note lp-size-note"></span></div>
      <div class="lp-canvas-wrap"><div class="lp-canvas-outer"><div class="lp-ruler-x"></div><div class="lp-ruler-y"></div><div class="lp-canvas lp-grid"></div></div></div>
    </div>
    <div class="lp-panel lp-props"><div class="lp-head">${__('Properties')}</div><div class="lp-body lp-properties"></div></div>
  </div>
</div>`);

    const $r = $container.find('.lp-designer'), canvas = $r.find('.lp-canvas'), $status = $r.find('.lp-status');
    let doc = null, fields = [], sel = [], zoom = 1, grid = true, snap = true, first_render = true;
    let drag = null, history = [], future = [], clipboard = [];
    let resolved = {};         // object index -> element resolved by the server (real values)
    let parts = {};            // object index -> every element of a multi-part object (Table)
    let table_fields = null;   // child tables of the source DocType, for Table objects
    let hidden = {};           // object index -> true when the server dropped it (hide if empty / empty code)
    let sample = null;         // {name, title} document used for the preview
    let preview_seq = 0, preview_timer = null;
    const link_fields = {};    // doctype -> promise of its fields (for {customer.tax_id})

    const esc = value => frappe.utils.escape_html(String(value == null ? '' : value));
    const clone = value => JSON.parse(JSON.stringify(value));
    const set_status = (text, err) => $status.text(text || '').toggleClass('err', !!err);
    const snapshot = () => JSON.stringify(doc && doc.objects ? doc.objects : []);
    const push_history = () => { history.push(snapshot()); if (history.length > 60) history.shift(); future = []; };
    const mm = value => Math.round(flt(value) * 10) / 10;
    const label_w = () => flt(doc.label_width_mm) || 100, label_h = () => flt(doc.label_height_mm) || 50;
    const scale = () => Math.max(1.5, Math.min(9, 620 / Math.max(1, label_w()))) * zoom;
    const mark_dirty = () => { if (opts.on_dirty) opts.on_dirty(); };
    const is_code = o => ['Barcode', 'QR Code', 'DataMatrix', 'PDF417', 'Aztec'].includes(o.object_type);
    const has_content = o => o.object_type === 'Text' || is_code(o);
    const is_table = o => o.object_type === 'Table';
    const content_of = o => o.content || (o.fieldname ? '{' + o.fieldname + '}' : (o.fixed_text || ''));
    const single = () => sel.length === 1 ? doc.objects[sel[0]] : null;
    const box_w = o => flt(o.width_mm) || (o.object_type === 'Line' ? 20 : 10);
    const box_h = o => o.object_type === 'Line' ? Math.max(flt(o.height_mm), 0.3)
        : (['QR Code', 'DataMatrix', 'Aztec'].includes(o.object_type) ? box_w(o) : (flt(o.height_mm) || 6));

    function set_content(o, value) {
        // Writing content upgrades an object made before content templates existed.
        o.content = value; o.fieldname = ''; o.fixed_text = '';
    }

    // ---- loading ------------------------------------------------------------
    function load_template() {
        doc = opts.get_doc();
        doc.objects = doc.objects || [];
        sel = []; history = []; future = []; first_render = true; resolved = {}; hidden = {}; parts = {}; table_fields = null;
        try {
            const saved = JSON.parse(localStorage.getItem('lp_sample:' + (doc.source_doctype || '')) || 'null');
            sample = saved && saved.name ? saved : null;
        } catch (e) { sample = null; }
        $r.find('.lp-sample-input').val(sample ? sample.name : '').attr('placeholder', doc.source_doctype ? __('Preview with a {0}...', [__(doc.source_doctype)]) : __('Preview with a document...'));
        return Promise.resolve(opts.get_fields ? opts.get_fields() : []).then(result => { fields = result || []; render(); show_zoom(); request_preview(0); });
    }

    // ---- server-resolved preview -----------------------------------------------
    function template_payload() {
        const keys = ['object_type', 'content', 'fieldname', 'fixed_text', 'barcode_type', 'font_size', 'alignment', 'wrap', 'max_lines', 'shrink_to_fit', 'inverse', 'hide_if_empty', 'show_text', 'print_condition', 'table_field', 'x_mm', 'y_mm', 'width_mm', 'height_mm', 'rotation', 'data_matrix_scale', 'image_url', 'z_index'];
        return {
            label_width_mm: doc.label_width_mm, label_height_mm: doc.label_height_mm, media_type: doc.media_type, vertical_gap_mm: doc.vertical_gap_mm,
            source_doctype: doc.source_doctype, source_child_table: doc.source_child_table, printer: doc.printer,
            objects: (doc.objects || []).map(o => { const out = {}; keys.forEach(k => { out[k] = o[k]; }); return out; }),
        };
    }
    const sample_source = () => (sample && doc.source_doctype ? { doctype: doc.source_doctype, name: sample.name } : {});
    function request_preview(delay) {
        clearTimeout(preview_timer);
        preview_timer = setTimeout(() => {
            if (!doc || !(doc.objects || []).length) { resolved = {}; hidden = {}; parts = {}; return; }
            const seq = ++preview_seq;
            label_printing.fetch_layout(template_payload(), sample_source()).then(layout => {
                if (seq !== preview_seq || !layout) return;
                resolved = {}; hidden = {}; parts = {};
                (layout.elements || []).forEach(el => { if (el.part) (parts[el.i] = parts[el.i] || []).push(el); else resolved[el.i] = el; });
                Object.keys(parts).forEach(i => { resolved[i] = parts[i][0]; });
                (doc.objects || []).forEach((o, i) => { if (!resolved[i] && o.object_type !== 'Image') hidden[i] = true; });
                set_status(sample ? __('Showing {0}', [sample.name]) : __('Sample values - pick a document to preview real data'));
                if (!drag) render(true);
            }, () => { if (seq === preview_seq) set_status(__('Preview could not be refreshed'), true); });
        }, delay == null ? 350 : delay);
    }

    // Element for the canvas: the object's live geometry + content resolved
    // by the server (or, until that arrives, the content template itself).
    function element_for(o, i) {
        const r = resolved[i];
        const el = {
            i, type: o.object_type, x: 0, y: 0, w: flt(o.width_mm), h: flt(o.height_mm), rotation: String(o.rotation || '0'),
            thickness: cint(o.font_size) || 2, image_url: o.image_url,
            barcode_type: o.barcode_type || 'Code 128', scale: cint(o.data_matrix_scale), show_text: o.show_text == null || !!cint(o.show_text),
            align: o.alignment || 'Left', wrap: !!cint(o.wrap), inverse: !!cint(o.inverse),
            font_mm: (r && r.font_mm) || (cint(o.font_size) || 28) / 8,
            max_lines: (r && r.max_lines) || cint(o.max_lines) || 1,
        };
        if (o.object_type === 'Text') el.text = r ? r.text : content_of(o);
        else if (is_code(o)) { el.value = r ? r.value : 'SAMPLE-0001'; if (r) el.error = r.error; }
        return el;
    }

    // ---- canvas ---------------------------------------------------------------
    function render_rulers(s) {
        const w = label_w(), h = label_h();
        const rx = $r.find('.lp-ruler-x').empty().css({ width: w * s }), ry = $r.find('.lp-ruler-y').empty().css({ height: h * s });
        const step = s > 7 ? 5 : (s > 3.5 ? 10 : 20);
        for (let x = 0; x <= w; x += step) rx.append(`<div class="lp-ruler-tick" style="left:${x * s}px">${x}</div>`);
        for (let y = 0; y <= h; y += step) ry.append(`<div class="lp-ruler-tick" style="top:${y * s}px">${y}</div>`);
    }
    function render_margin_guide(s) {
        const ml = flt(doc.margin_left_mm), mr = flt(doc.margin_right_mm), mt = flt(doc.margin_top_mm), mb = flt(doc.margin_bottom_mm);
        if (!ml && !mr && !mt && !mb) return;
        canvas.append($('<div class="lp-margin-guide"></div>').css({ left: ml * s, top: mt * s, width: Math.max(0, (label_w() - ml - mr) * s), height: Math.max(0, (label_h() - mt - mb) * s) }));
    }

    function render(skip_properties) {
        if (!doc) return;
        if (!drag && !first_render) mark_dirty();
        first_render = false;
        sel = sel.filter(i => i >= 0 && i < doc.objects.length);
        const s = scale();
        canvas.css({ width: label_w() * s, height: label_h() * s, backgroundSize: `${5 * s}px ${5 * s}px` }).toggleClass('lp-grid', grid).empty();
        $r.find('.lp-size-note').text(`${mm(label_w())} × ${mm(label_h())} mm`);
        render_rulers(s);
        doc.objects.map((o, i) => ({ o, i })).sort((a, b) => (flt(a.o.z_index) || 0) - (flt(b.o.z_index) || 0)).forEach(({ o, i }) => {
            const $box = $('<div class="lp-box"></div>').attr('data-i', i)
                .toggleClass('selected', sel.includes(i)).toggleClass('single', sel.length === 1).toggleClass('locked', !!cint(o.locked)).toggleClass('lp-ghost', !!hidden[i])
                .css({ left: flt(o.x_mm) * s, top: flt(o.y_mm) * s, minWidth: box_w(o) * s, minHeight: box_h(o) * s, zIndex: (cint(o.z_index) || 1) + (sel.includes(i) ? 300 : 0) });
            if (o.object_type === 'Table') {
                // A table is many elements (cells + frame) positioned inside its box.
                $box.css({ width: box_w(o) * s, height: box_h(o) * s });
                if (parts[i]) parts[i].forEach(p => $box.append(label_printing.element_node(Object.assign({}, p, { x: p.x - flt(o.x_mm), y: p.y - flt(o.y_mm) }), s)));
                else $box.css({ border: '1px dashed #888', fontSize: '11px', color: '#666' }).text(__('Item table'));
            } else {
                // A barcode's printed size comes from its data and module size, not
                // from a box the user drags. Once it is drawn, the object's width /
                // height are set to that real size, so its frame, the align tools
                // and the snap guides all work with what actually prints.
                $box.append(label_printing.element_node(element_for(o, i), s, is_code(o) ? size => {
                    const w = mm(size.width_mm), h = mm(size.height_mm), two_d = o.object_type !== 'Barcode';
                    if (Math.abs(flt(o.width_mm) - w) > 0.2) o.width_mm = w;
                    if (two_d && Math.abs(flt(o.height_mm) - h) > 0.2) o.height_mm = h;
                    $box.css({ minWidth: 0, minHeight: 0, width: w * s, height: (two_d ? h : box_h(o)) * s });
                } : null));
            }
            ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(c => $box.append(`<span class="lp-handle ${c}" data-c="${c}"></span>`));
            if (hidden[i]) $box.attr('title', __('Not printed for this document (empty value)'));
            canvas.append($box);
        });
        render_margin_guide(s);
        render_left();
        if (!skip_properties) render_properties();
    }

    function render_left() {
        const b = $r.find('.lp-left').empty();
        if (!doc.objects.length) {
            b.append(`<div class="lp-muted">${__('Add an object from the bar above, then set its content in Properties.')}</div>`);
            return;
        }
        doc.objects.map((o, i) => ({ o, i })).sort((a, b2) => (flt(b2.o.z_index) || 0) - (flt(a.o.z_index) || 0)).forEach(({ o, i }) => {
            const text = has_content(o) ? content_of(o) : (is_table(o) ? (o.content || '').split('\n').map(l => l.split('|')[0].trim()).join(', ') : (o.object_type === 'Image' ? (o.image_url || '').split('/').pop() : ''));
            $(`<div class="lp-layer-row"><span class="lp-layer-type">${esc(__(o.object_type === 'Rectangle' ? 'Box' : o.object_type))}</span><span class="lp-layer-text">${esc(text)}</span></div>`)
                .toggleClass('selected', sel.includes(i))
                .on('click', e => { select(i, e.shiftKey || e.ctrlKey || e.metaKey); render(); }).appendTo(b);
        });
    }

    function select(i, additive) {
        if (additive) sel = sel.includes(i) ? sel.filter(x => x !== i) : sel.concat(i);
        else if (!sel.includes(i)) sel = [i];
    }

    // ---- adding / cloning --------------------------------------------------------
    function add_object(type, preset) {
        push_history();
        const count = doc.objects.length;
        const square = ['QR Code', 'DataMatrix', 'Aztec'].includes(type);
        const values = Object.assign({
            object_type: type, content: type === 'Text' ? __('Text') : (type === 'Table' ? 'Item | {item_code} | 30\nDescription | {item_name} |\nQty | {qty|number:0} | 14 | Right' : ((type === 'Line' || type === 'Rectangle' || type === 'Image') ? '' : '{name}')),
            fieldname: '', fixed_text: '', barcode_type: 'Code 128', font: '0', font_size: type === 'Line' || type === 'Rectangle' ? 2 : (type === 'Table' ? 22 : 28), alignment: 'Left',
            x_mm: 3 + (count % 5) * 3, y_mm: 3 + (count % 8) * 5,
            width_mm: type === 'Table' ? Math.max(30, label_w() - 6) : (type === 'Text' ? 40 : (square ? 15 : (type === 'Rectangle' ? 30 : (type === 'Line' ? 40 : 35)))),
            height_mm: type === 'Table' ? 30 : (type === 'Text' ? 5 : (square ? 15 : (type === 'Line' ? 0 : (type === 'Rectangle' ? 15 : 12)))),
            rotation: '0', data_matrix_scale: type === 'DataMatrix' ? 5 : 4, show_text: 1, wrap: 0, max_lines: 0, shrink_to_fit: 0, inverse: 0, hide_if_empty: 0,
            z_index: count + 1, locked: 0,
        }, preset || {});
        opts.new_row(values);
        sel = [doc.objects.length - 1];
        render(); request_preview(0);
    }
    function clone_object(o, dx) {
        const n = clone(o);
        ['name', 'idx', 'creation', 'modified', 'owner', 'modified_by', '__islocal', '__unsaved'].forEach(k => delete n[k]);
        n.x_mm = flt(n.x_mm) + (dx == null ? 2 : dx); n.y_mm = flt(n.y_mm) + (dx == null ? 2 : dx); n.z_index = doc.objects.length + 1;
        return opts.new_row(n);
    }

    // ---- pointer: move (all selected) / resize (single) with snapping ---------------
    function bounds(indexes) {
        const xs = [], ys = [], xe = [], ye = [];
        indexes.forEach(i => { const o = doc.objects[i]; xs.push(flt(o.x_mm)); ys.push(flt(o.y_mm)); xe.push(flt(o.x_mm) + box_w(o)); ye.push(flt(o.y_mm) + box_h(o)); });
        return { x: Math.min(...xs), y: Math.min(...ys), x2: Math.max(...xe), y2: Math.max(...ye) };
    }
    function snap_lines() {
        const xs = [0, label_w() / 2, label_w()], ys = [0, label_h() / 2, label_h()];
        doc.objects.forEach((o, i) => {
            if (sel.includes(i)) return;
            xs.push(flt(o.x_mm), flt(o.x_mm) + box_w(o) / 2, flt(o.x_mm) + box_w(o));
            ys.push(flt(o.y_mm), flt(o.y_mm) + box_h(o) / 2, flt(o.y_mm) + box_h(o));
        });
        return { xs, ys };
    }
    // Offset that snaps one of `edges` onto a nearby guide line (within 0.8 mm).
    function snap_delta(edges, lines) {
        let best = null;
        edges.forEach(e => lines.forEach(l => { const d = l - e; if (Math.abs(d) <= 0.8 && (best === null || Math.abs(d) < Math.abs(best.d))) best = { d, line: l }; }));
        return best;
    }
    function show_guides(vx, hy) {
        canvas.find('.lp-guide').remove();
        const s = scale();
        if (vx != null) canvas.append($('<div class="lp-guide"></div>').css({ left: vx * s, top: 0, width: 1, height: label_h() * s }));
        if (hy != null) canvas.append($('<div class="lp-guide"></div>').css({ top: hy * s, left: 0, height: 1, width: label_w() * s }));
    }

    canvas.on('pointerdown', function (e) {
        const $box = $(e.target).closest('.lp-box');
        $r.focus();
        if (!$box.length) { if (sel.length) { sel = []; render(); } return; }
        const i = cint($box.attr('data-i')), o = doc.objects[i];
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        const handle = $(e.target).hasClass('lp-handle') ? $(e.target).attr('data-c') : null;
        e.preventDefault();
        select(i, additive && !handle);
        if (handle) sel = [i];
        if (!sel.includes(i) || sel.some(k => cint(doc.objects[k].locked))) { render(); return; }
        push_history();
        drag = {
            handle, startX: e.clientX, startY: e.clientY, scale: scale(), moved: false,
            start: sel.map(k => ({ k, x: flt(doc.objects[k].x_mm), y: flt(doc.objects[k].y_mm), w: box_w(doc.objects[k]), h: box_h(doc.objects[k]) })),
            box: bounds(sel), lines: snap_lines(),
        };
        try { canvas.get(0).setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
        render();
    });
    canvas.on('pointermove', function (e) {
        if (!drag) return;
        let dx = (e.clientX - drag.startX) / drag.scale, dy = (e.clientY - drag.startY) / drag.scale;
        if (!drag.moved && Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) return;
        drag.moved = true;
        let gx = null, gy = null;
        const round = v => snap ? Math.round(v * 2) / 2 : mm(v);
        if (!drag.handle) {
            const b = drag.box, w = b.x2 - b.x, h = b.y2 - b.y;
            if (snap) {
                const sx = snap_delta([b.x + dx, b.x + dx + w / 2, b.x + dx + w], drag.lines.xs), sy = snap_delta([b.y + dy, b.y + dy + h / 2, b.y + dy + h], drag.lines.ys);
                if (sx) { dx += sx.d; gx = sx.line; } else dx = round(b.x + dx) - b.x;
                if (sy) { dy += sy.d; gy = sy.line; } else dy = round(b.y + dy) - b.y;
            }
            dx = Math.max(-b.x, dx); dy = Math.max(-b.y, dy);
            drag.start.forEach(st => { const o = doc.objects[st.k]; o.x_mm = mm(st.x + dx); o.y_mm = mm(st.y + dy); });
        } else {
            const st = drag.start[0], o = doc.objects[st.k], c = drag.handle;
            let x = st.x, y = st.y, w = st.w, h = st.h;
            if (c.includes('e')) { let x2 = st.x + st.w + dx; const sx = snap && snap_delta([x2], drag.lines.xs); if (sx) { x2 += sx.d; gx = sx.line; } else x2 = round(x2); w = Math.max(1, x2 - st.x); }
            if (c.includes('w')) { let nx = st.x + dx; const sx = snap && snap_delta([nx], drag.lines.xs); if (sx) { nx += sx.d; gx = sx.line; } else nx = round(nx); nx = Math.max(0, Math.min(nx, st.x + st.w - 1)); w = st.x + st.w - nx; x = nx; }
            if (c.includes('s')) { let y2 = st.y + st.h + dy; const sy = snap && snap_delta([y2], drag.lines.ys); if (sy) { y2 += sy.d; gy = sy.line; } else y2 = round(y2); h = Math.max(o.object_type === 'Line' ? 0 : 1, y2 - st.y); }
            if (c.includes('n')) { let ny = st.y + dy; const sy = snap && snap_delta([ny], drag.lines.ys); if (sy) { ny += sy.d; gy = sy.line; } else ny = round(ny); ny = Math.max(0, Math.min(ny, st.y + st.h - 1)); h = st.y + st.h - ny; y = ny; }
            o.x_mm = mm(x); o.y_mm = mm(y); o.width_mm = mm(w);
            if (!['QR Code', 'DataMatrix', 'Aztec'].includes(o.object_type)) o.height_mm = mm(h);
        }
        render(true);
        show_guides(gx, gy);
    });
    $(document).off('pointerup.' + ns).on('pointerup.' + ns, function () {
        if (!drag) return;
        const moved = drag.moved, resized = !!drag.handle;
        drag = null;
        if (!moved) history.pop();
        render();
        if (moved && resized) request_preview(0); // wrap / shrink-to-fit depend on the box size
    });

    // ---- toolbar ------------------------------------------------------------------
    const palette = $r.find('.lp-palette');
    label_printing.OBJECT_PALETTE.forEach(t => {
        $('<button type="button" class="btn btn-xs btn-default"></button>').text(__(t.label)).on('click', () => add_object(t.type, t.preset)).appendTo(palette);
    });

    function do_align(mode) {
        if (!sel.length) return;
        push_history();
        const objs = sel.map(i => doc.objects[i]).filter(o => !cint(o.locked));
        // one object aligns to the label; several align to their own bounds
        const b = sel.length === 1 ? { x: 0, y: 0, x2: label_w(), y2: label_h() } : bounds(sel);
        if (mode === 'hdist' || mode === 'vdist') {
            if (objs.length < 3) { history.pop(); return frappe.show_alert({ message: __('Select three or more objects to space them evenly.'), indicator: 'orange' }); }
            const horiz = mode === 'hdist', size = o => horiz ? box_w(o) : box_h(o), pos = horiz ? 'x_mm' : 'y_mm';
            const sorted = objs.slice().sort((a, c) => flt(a[pos]) - flt(c[pos]));
            const span = (horiz ? b.x2 - b.x : b.y2 - b.y) - sorted.reduce((n, o) => n + size(o), 0);
            let cursor = horiz ? b.x : b.y;
            const gap = span / (sorted.length - 1);
            sorted.forEach(o => { o[pos] = mm(cursor); cursor += size(o) + gap; });
        } else {
            objs.forEach(o => {
                if (mode === 'left') o.x_mm = mm(b.x);
                if (mode === 'right') o.x_mm = mm(b.x2 - box_w(o));
                if (mode === 'hcenter') o.x_mm = mm((b.x + b.x2) / 2 - box_w(o) / 2);
                if (mode === 'top') o.y_mm = mm(b.y);
                if (mode === 'bottom') o.y_mm = mm(b.y2 - box_h(o));
                if (mode === 'vcenter') o.y_mm = mm((b.y + b.y2) / 2 - box_h(o) / 2);
            });
        }
        render();
    }
    $r.find('.lp-align').on('click', function () { do_align($(this).attr('data-a')); });
    $r.find('.lp-undo').on('click', do_undo);
    $r.find('.lp-redo').on('click', do_redo);
    $r.find('.lp-grid-btn').on('click', function () { grid = !grid; $(this).toggleClass('on', grid); render(true); });
    $r.find('.lp-snap').on('click', function () { snap = !snap; $(this).toggleClass('on', snap); });
    // the percentage shown is the label's size on screen relative to its real size
    const show_zoom = () => $r.find('.lp-zoom').text(Math.round(scale() / label_printing.PX_PER_MM * 100) + '%').attr('title', __('Size on screen compared with the real label'));
    const base_scale = () => Math.max(1.5, Math.min(9, 620 / Math.max(1, label_w())));
    const set_zoom = z => { zoom = Math.max(.2, Math.min(4, z)); show_zoom(); render(true); };
    $r.find('.lp-actual').on('click', () => set_zoom(label_printing.PX_PER_MM / base_scale()));
    $r.find('.lp-zoom-in').on('click', () => set_zoom(zoom + .15));
    $r.find('.lp-zoom-out').on('click', () => set_zoom(zoom - .15));
    $r.find('.lp-fit').on('click', () => {
        const wrap = $r.find('.lp-canvas-wrap');
        const base = Math.max(1.5, Math.min(9, 620 / Math.max(1, label_w())));
        set_zoom(Math.min((wrap.width() - 70) / (label_w() * base), (wrap.height() - 70) / (label_h() * base)));
    });

    function do_delete() { if (!sel.length) return; push_history(); doc.objects = doc.objects.filter((o, i) => !sel.includes(i)); doc.objects.forEach((o, i) => { o.idx = i + 1; }); sel = []; render(); request_preview(0); }
    function do_copy() { clipboard = sel.map(i => clone(doc.objects[i])); }
    function do_paste() { if (!clipboard.length) return; push_history(); const first = doc.objects.length; clipboard.forEach(o => clone_object(o)); sel = clipboard.map((o, k) => first + k); render(); request_preview(0); }
    function do_duplicate() { do_copy(); do_paste(); }
    function restore(state) { doc.objects = JSON.parse(state); sel = []; render(); request_preview(0); }
    function do_undo() { if (!history.length) return; future.push(snapshot()); restore(history.pop()); }
    function do_redo() { if (!future.length) return; history.push(snapshot()); restore(future.pop()); }
    function reorder(direction) {
        if (!sel.length) return;
        push_history();
        const zs = doc.objects.map(o => cint(o.z_index) || 1);
        sel.forEach(i => { doc.objects[i].z_index = direction > 0 ? Math.max(...zs) + 1 : Math.max(1, Math.min(...zs) - 1); });
        if (direction < 0 && Math.min(...zs) <= 1) doc.objects.forEach((o, i) => { if (!sel.includes(i)) o.z_index = (cint(o.z_index) || 1) + 1; });
        render();
    }

    $r.off('keydown.' + ns).on('keydown.' + ns, function (e) {
        if (!doc) return;
        const tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) { if (e.key === 'Escape') e.target.blur(); return; }
        const meta = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
        const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
        if (arrows[key] && sel.length) {
            e.preventDefault();
            const step = e.shiftKey ? 5 : (e.altKey ? 0.1 : 0.5);
            push_history();
            sel.forEach(i => { const o = doc.objects[i]; if (cint(o.locked)) return; o.x_mm = Math.max(0, mm(flt(o.x_mm) + arrows[key][0] * step)); o.y_mm = Math.max(0, mm(flt(o.y_mm) + arrows[key][1] * step)); });
            render();
        } else if (meta && key === 'z' && !e.shiftKey) { e.preventDefault(); do_undo(); }
        else if (meta && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); do_redo(); }
        else if (meta && key === 'c') { e.preventDefault(); do_copy(); }
        else if (meta && key === 'v') { e.preventDefault(); do_paste(); }
        else if (meta && key === 'd') { e.preventDefault(); do_duplicate(); }
        else if (meta && key === 'a') { e.preventDefault(); sel = doc.objects.map((o, i) => i); render(); }
        else if (key === 'delete' || key === 'backspace') { e.preventDefault(); do_delete(); }
        else if (key === 'escape') { sel = []; render(); }
    });

    // ---- sample document ----------------------------------------------------------
    let sample_timer = null;
    const $sample_input = $r.find('.lp-sample-input'), $sample_results = $r.find('.lp-sample-results');
    async function search_sample() {
        if (!doc.source_doctype) return;
        const r = await frappe.call({ method: 'label_printing.api.search_documents', args: { doctype: doc.source_doctype, txt: $sample_input.val() } });
        $sample_results.empty().show();
        $(`<div class="lp-pick-row">${__('No document (sample values)')}</div>`).on('click', () => choose_sample(null)).appendTo($sample_results);
        (r.message || []).forEach(row => {
            $(`<div class="lp-pick-row"><span>${esc(row.name)}</span><span class="lp-pick-code">${esc(row.title && row.title !== row.name ? row.title : '')}</span></div>`).on('click', () => choose_sample(row)).appendTo($sample_results);
        });
    }
    function choose_sample(row) {
        sample = row ? { name: row.name, title: row.title } : null;
        try { localStorage.setItem('lp_sample:' + (doc.source_doctype || ''), JSON.stringify(sample)); } catch (e) { /* private mode */ }
        $sample_input.val(sample ? sample.name : '');
        $sample_results.hide();
        request_preview(0);
    }
    $sample_input.on('focus input', () => { clearTimeout(sample_timer); sample_timer = setTimeout(search_sample, 250); });
    $(document).off('pointerdown.' + ns).on('pointerdown.' + ns, e => {
        if (!$(e.target).closest('.lp-sample').length) $sample_results.hide();
        if (!$(e.target).closest('.lp-picker, .lp-insert').length) $r.find('.lp-picker').remove();
    });

    // ---- printer code + test print ---------------------------------------------------
    function render_code(send) {
        if (!doc.printer) { frappe.msgprint(__('Select a Compatible Printer on the template first.')); return Promise.reject(new Error('no printer')); }
        const src = sample_source();
        return frappe.call({
            method: 'label_printing.print_api.render_template_code',
            args: { template: JSON.stringify(template_payload()), source_doctype: src.doctype || null, source_name: src.name || null, printer: doc.printer, send: send ? 1 : 0 },
        }).then(r => r.message);
    }
    $r.find('.lp-code').on('click', () => render_code(false).then(out => {
        const d = new frappe.ui.Dialog({ title: __('{0} sent to the printer', [out.language]), size: 'large', fields: [{ fieldname: 'code', fieldtype: 'Code', options: 'Text', read_only: 1 }], primary_action_label: __('Close'), primary_action() { d.hide(); } });
        d.set_value('code', out.code || ''); d.show();
    }, () => {}));
    $r.find('.lp-test').on('click', async function () {
        const $btn = $(this).prop('disabled', true);
        try {
            const out = await render_code(true);
            if (!out.sent) {
                const device = await label_printing.browser_print.resolve_device(out.printer);
                await label_printing.browser_print.send(device, out.code);
            }
            frappe.show_alert({ message: __('Test label sent to {0}', [out.printer.printer_name || out.printer.name]), indicator: 'green' });
        } catch (e) {
            if (e && e.message && e.message !== 'no printer') frappe.msgprint({ title: __('Test Print failed'), indicator: 'red', message: esc(e.message) });
        }
        $btn.prop('disabled', false);
    });

    // ---- field picker ------------------------------------------------------------------
    function load_table_fields() {
        if (!table_fields) {
            table_fields = doc.source_doctype
                ? frappe.call({ method: 'label_printing.api.get_child_doctypes', args: { parent_doctype: doc.source_doctype } }).then(r => r.message || [], () => [])
                : Promise.resolve([]);
        }
        return table_fields;
    }
    function fields_of(doctype) {
        if (!link_fields[doctype]) {
            link_fields[doctype] = frappe.call({ method: 'label_printing.api.get_doctype_fields', args: { doctype } }).then(r => r.message || [], () => []);
        }
        return link_fields[doctype];
    }
    // Opens a searchable list under $anchor; calls insert('{path}') on pick.
    // A Link field can be opened (›) to pick a field of the linked document.
    function open_picker($anchor, insert) {
        $r.find('.lp-picker').remove();
        const $p = $(`<div class="lp-picker" style="left:0;right:0"><div style="padding:6px"><input type="text" class="lp-picker-search" placeholder="${__('Search fields...')}" style="width:100%;padding:5px 7px;border:1px solid var(--border-color);border-radius:4px;background:var(--control-bg);font-size:12px"></div><div class="lp-picker-list"></div></div>`);
        $anchor.after($p);
        let trail = []; // [{label, value, doctype}] of opened Link fields
        async function draw() {
            const q = $p.find('.lp-picker-search').val().toLowerCase().trim();
            const $list = $p.find('.lp-picker-list').empty();
            const prefix = trail.map(t => t.value).join('.');
            let groups;
            if (trail.length) {
                $(`<div class="lp-pick-row"><b>‹ ${__('Back')}</b><span class="lp-pick-code">${esc(trail.map(t => t.label).join(' › '))}</span></div>`).on('click', () => { trail.pop(); draw(); }).appendTo($list);
                const list = [{ value: 'name', label: __('ID') }].concat(await fields_of(trail[trail.length - 1].doctype));
                groups = [{ name: trail[trail.length - 1].doctype, items: list }];
            } else {
                groups = [];
                const current = single();
                if (current && is_table(current)) {
                    const tables = await load_table_fields();
                    const t = tables.find(x => x.fieldname === current.table_field) || tables.find(x => x.fieldname === doc.source_child_table) || tables[0];
                    if (t) groups.push({ name: t.child_doctype, items: await fields_of(t.child_doctype) });
                }
                fields.forEach(f => { let g = groups.find(x => x.name === (f.group || '')); if (!g) groups.push(g = { name: f.group || '', items: [] }); g.items.push(f); });
                groups.push({ name: __('Label'), items: label_printing.SPECIAL_FIELDS.map(f => ({ value: f.value, label: __(f.label) })) });
            }
            groups.forEach(g => {
                const items = g.items.filter(f => !q || (f.label || '').toLowerCase().includes(q) || f.value.toLowerCase().includes(q));
                if (!items.length) return;
                if (g.name) $list.append(`<div class="lp-pick-group">${esc(__(g.name))}</div>`);
                items.slice(0, 80).forEach(f => {
                    const path = (prefix ? prefix + '.' : '') + f.value;
                    const $row = $(`<div class="lp-pick-row"><span>${esc(f.label || f.value)}</span><span class="lp-pick-code">{${esc(path)}}</span></div>`);
                    $row.on('click', () => { insert('{' + path + '}'); $p.remove(); });
                    if (f.options && trail.length < 2) {
                        $(`<button type="button" class="btn btn-xs btn-default" title="${__('Fields of the linked {0}', [esc(f.options)])}">›</button>`)
                            .on('click', e => { e.stopPropagation(); trail.push({ label: f.label || f.value, value: f.value, doctype: f.options }); $p.find('.lp-picker-search').val(''); draw(); }).appendTo($row);
                    }
                    $list.append($row);
                });
            });
            if (!$list.children().length) $list.append(`<div class="lp-pick-row lp-muted">${__('No matching fields')}</div>`);
        }
        $p.find('.lp-picker-search').on('input', draw).focus();
        draw();
    }

    // ---- properties -----------------------------------------------------------------------
    const NUMERIC = ['x_mm', 'y_mm', 'width_mm', 'height_mm', 'font_size', 'z_index', 'max_lines', 'data_matrix_scale'];
    const CONTENT_PROPS = ['content', 'object_type', 'barcode_type', 'font_mm', 'wrap', 'max_lines', 'shrink_to_fit', 'hide_if_empty', 'width_mm', 'height_mm', 'data_matrix_scale', 'show_text', 'print_condition', 'table_field', 'x_mm', 'y_mm'];
    const options_html = (list, current) => list.map(x => `<option value="${esc(x)}" ${String(x) === String(current) ? 'selected' : ''}>${esc(__(x))}</option>`).join('');
    const check = (p, label, o) => `<label class="lp-check"><input type="checkbox" data-p="${p}" ${cint(o[p]) ? 'checked' : ''}> ${label}</label>`;
    const num = (p, label, value, step) => `<div class="lp-field"><label>${label}</label><input type="number" step="${step || 0.1}" data-p="${p}" data-live="1" value="${value}"></div>`;

    function apply_prop(o, p, raw) {
        if (p === 'content') return set_content(o, raw);
        if (p === 'font_mm') { o.font_size = Math.max(8, Math.round(flt(raw) * 8)); return; } // stored as dots at 203 dpi
        o[p] = NUMERIC.includes(p) ? flt(raw) : raw;
    }

    function render_properties() {
        const b = $r.find('.lp-properties').empty();
        if (!sel.length) {
            b.html(`<div class="lp-muted">${__('Select an object to edit it, or add one from the bar above.')}<br><br>${__('Shift-click selects several. Arrow keys nudge 0.5 mm (Shift: 5 mm, Alt: 0.1 mm). Ctrl+D duplicates.')}</div>`);
            return;
        }
        if (sel.length > 1) {
            b.html(`<div class="lp-muted">${__('{0} objects selected. Use the align buttons above, drag to move them together, or press Delete.', [sel.length])}</div>
                <div style="margin-top:10px"><button class="btn btn-xs btn-default lp-dup">${__('Duplicate')}</button> <button class="btn btn-xs btn-default lp-del">${__('Delete')}</button></div>`);
            b.find('.lp-dup').on('click', do_duplicate); b.find('.lp-del').on('click', do_delete);
            return;
        }
        const o = single();
        b.append(`<div class="lp-field"><label>${__('Type')}</label><select data-p="object_type">${options_html(['Text', 'Barcode', 'QR Code', 'DataMatrix', 'PDF417', 'Aztec', 'Image', 'Line', 'Rectangle', 'Table'], o.object_type)}</select></div>`);

        if (has_content(o)) {
            b.append(`<div class="lp-field"><label>${o.object_type === 'Text' ? __('Content') : __('Value to encode')}</label>
                <textarea data-p="content" data-live="1" spellcheck="false">${esc(content_of(o))}</textarea>
                <div style="display:flex;gap:5px;margin-top:4px"><button type="button" class="btn btn-xs btn-default lp-insert">${__('Insert Field')}</button>
                <select class="lp-format" style="flex:1" title="${__('Format the field at the cursor')}">${label_printing.FORMATS.map(f => `<option value="${esc(f.value)}">${esc(__(f.label))}</option>`).join('')}</select></div>
                <div class="lp-muted" style="margin-top:4px">${__('Type text and insert fields, e.g. Qty: {qty} {uom}')}</div></div>`);
        }
        const r_el = resolved[sel[0]];
        if (r_el && r_el.error) b.append(`<div class="lp-muted" style="color:var(--red-600,#c0392b);margin-bottom:8px">${esc(r_el.error)} ${__('This label will not print until it is fixed.')}</div>`);
        if (is_table(o)) {
            b.append(`<div class="lp-field"><label>${__('Columns - one per line: Heading | Content | Width mm | Align')}</label>
                <textarea data-p="content" data-live="1" spellcheck="false" style="min-height:96px;font-family:var(--font-family-monospace,monospace)">${esc(o.content || '')}</textarea>
                <div style="display:flex;gap:5px;margin-top:4px"><button type="button" class="btn btn-xs btn-default lp-insert">${__('Insert Field')}</button></div>
                <div class="lp-muted" style="margin-top:4px">${__('Leave a width blank to share the remaining space. Align: Left, Center or Right.')}</div></div>`);
            b.append(`<div class="lp-field"><label>${__('Rows from')}</label><select data-p="table_field" class="lp-table-field"><option value="">${__('Default table')}</option></select></div>`);
            b.append(`<div class="lp-g2">${num('font_mm', __('Text height (mm)'), mm((cint(o.font_size) || 22) / 8), 0.25)}${num('max_lines', __('Max rows (0 = fit box)'), cint(o.max_lines), 1)}</div>`);
            load_table_fields().then(list => {
                const $s = b.find('.lp-table-field');
                list.forEach(t => $s.append($('<option>').val(t.fieldname).text(t.display || t.fieldname)));
                $s.val(o.table_field || '');
            });
        }
        if (o.object_type === 'Text') {
            b.append(`<div class="lp-g2">${num('font_mm', __('Text height (mm)'), mm((cint(o.font_size) || 28) / 8), 0.25)}
                <div class="lp-field"><label>${__('Align')}</label><select data-p="alignment">${options_html(['Left', 'Center', 'Right'], o.alignment || 'Left')}</select></div></div>`);
            b.append(check('wrap', __('Wrap onto several lines'), o));
            if (cint(o.wrap)) b.append(num('max_lines', __('Max lines (0 = as many as fit the box)'), cint(o.max_lines), 1));
            b.append(check('shrink_to_fit', __('Shrink text to fit the box'), o));
            b.append(check('inverse', __('White on black'), o));
        }
        if (o.object_type === 'Barcode') {
            b.append(`<div class="lp-field"><label>${__('Barcode type')}</label><select data-p="barcode_type">${options_html(label_printing.BARCODE_TYPES, o.barcode_type || 'Code 128')}</select></div>`);
            b.append(check('show_text', __('Show the value under the bars'), Object.assign({}, o, { show_text: o.show_text == null ? 1 : o.show_text })));
        }
        if (['QR Code', 'DataMatrix', 'Aztec'].includes(o.object_type)) {
            b.append(num('data_matrix_scale', __('Module size (dots, 1-10) - sets the printed size'), cint(o.data_matrix_scale) || 4, 1));
        }
        if (has_content(o)) b.append(check('hide_if_empty', __('Do not print when the value is empty'), o));
        if (o.object_type === 'Image') {
            b.append(`<div class="lp-field"><label>${__('Image')}</label><div class="lp-muted" style="word-break:break-all;margin-bottom:4px">${esc(o.image_url || __('No image yet'))}</div>
                <button type="button" class="btn btn-xs btn-default lp-upload">${o.image_url ? __('Replace Image') : __('Upload Image')}</button>
                <div class="lp-muted" style="margin-top:4px">${__('Printed in black and white. Simple, high-contrast logos work best.')}</div></div>`);
        }
        if (o.object_type === 'Line' || o.object_type === 'Rectangle') {
            b.append(num('font_size', __('Line thickness (dots, 8 = 1 mm)'), cint(o.font_size) || 2, 1));
        }

        b.append(`<div class="lp-field" style="margin-top:8px"><label>${__('Print only when (optional)')}</label><input type="text" data-p="print_condition" value="${esc(o.print_condition || '')}" placeholder="${__('e.g. is_return  or  customer.territory = Export')}"></div>`);
        b.append(`<div class="lp-sec">${__('Position and size (mm)')}</div>`);
        b.append(`<div class="lp-g4">${num('x_mm', 'X', mm(o.x_mm))}${num('y_mm', 'Y', mm(o.y_mm))}${num('width_mm', __('W'), mm(o.width_mm))}${num('height_mm', __('H'), mm(o.height_mm))}</div>`);
        b.append(`<div class="lp-field"><label>${__('Rotation')}</label><select data-p="rotation">${options_html(['0', '90', '180', '270'], String(o.rotation || '0'))}</select></div>`);
        b.append(`<div style="display:flex;gap:4px;flex-wrap:wrap">
            <button class="btn btn-xs btn-default lp-front">${__('Bring to Front')}</button><button class="btn btn-xs btn-default lp-back">${__('Send to Back')}</button>
            <button class="btn btn-xs btn-default lp-dup">${__('Duplicate')}</button><button class="btn btn-xs btn-default lp-lock">${cint(o.locked) ? __('Unlock') : __('Lock')}</button>
            <button class="btn btn-xs btn-default lp-del">${__('Delete')}</button></div>`);

        // While typing, update the object and redraw the canvas only; never
        // rebuild this panel mid-edit (the focused input would be recreated
        // and lose the cursor). The full rebuild happens on 'change'.
        let typing_snapshot = false;
        b.find('[data-p]').on('input', function () {
            if ($(this).attr('data-live') !== '1') return;
            if (!typing_snapshot) { push_history(); typing_snapshot = true; }
            const p = $(this).attr('data-p');
            apply_prop(o, p, $(this).val());
            render(true);
            if (CONTENT_PROPS.includes(p)) request_preview();
        });
        b.find('[data-p]').on('change', function () {
            const p = $(this).attr('data-p');
            if (!typing_snapshot) push_history();
            typing_snapshot = false;
            apply_prop(o, p, $(this).is(':checkbox') ? ($(this).is(':checked') ? 1 : 0) : $(this).val());
            if (p === 'object_type' && has_content(o) && !content_of(o)) set_content(o, o.object_type === 'Text' ? __('Text') : '{name}');
            if (p === 'object_type' && is_table(o) && !(o.content || '').includes('|')) { o.content = 'Item | {item_code} | 30\nQty | {qty|number:0} | 14 | Right'; o.fieldname = ''; o.fixed_text = ''; if (flt(o.height_mm) < 15) o.height_mm = 30; }
            render();
            if (CONTENT_PROPS.includes(p) || p === 'alignment' || p === 'inverse') request_preview(0);
        });

        const $ta = b.find('textarea[data-p="content"]');
        const insert_at_cursor = text => {
            const el = $ta.get(0); if (!el) return;
            const start = el.selectionStart == null ? el.value.length : el.selectionStart, end = el.selectionEnd == null ? start : el.selectionEnd;
            // A fresh object's placeholder text is replaced rather than appended to.
            const base = (el.value === __('Text') || (is_code(o) && el.value === '{name}')) ? '' : el.value;
            el.value = base === el.value ? el.value.slice(0, start) + text + el.value.slice(end) : text;
            push_history(); set_content(o, el.value); render(true); request_preview(0); el.focus();
        };
        b.find('.lp-insert').on('click', function () { open_picker($(this).parent(), insert_at_cursor); });
        b.find('.lp-format').on('change', function () {
            // Applies to the placeholder the cursor is in, or the last one.
            const fmt = $(this).val(), el = $ta.get(0); $(this).val('');
            if (!el) return;
            const re = /\{\s*([A-Za-z_][\w.]*)\s*((?:\|[^{}|]*)*)\}/g; let m, target = null;
            while ((m = re.exec(el.value))) { target = m; if (el.selectionStart >= m.index && el.selectionStart <= m.index + m[0].length) break; }
            if (!target) return frappe.show_alert({ message: __('Insert a field first, then choose its format.'), indicator: 'orange' });
            el.value = el.value.slice(0, target.index) + '{' + target[1] + (fmt ? '|' + fmt : '') + '}' + el.value.slice(target.index + target[0].length);
            push_history(); set_content(o, el.value); render(true); request_preview(0);
        });
        b.find('.lp-upload').on('click', () => {
            new frappe.ui.FileUploader({
                doctype: 'Label Template', docname: doc.__islocal ? undefined : doc.name, restrictions: { allowed_file_types: ['image/*'] }, make_attachments_public: true,
                on_success(file) { push_history(); o.image_url = file.file_url; render(); request_preview(0); },
            });
        });
        b.find('.lp-front').on('click', () => reorder(1));
        b.find('.lp-back').on('click', () => reorder(-1));
        b.find('.lp-dup').on('click', do_duplicate);
        b.find('.lp-del').on('click', do_delete);
        b.find('.lp-lock').on('click', () => { push_history(); o.locked = cint(o.locked) ? 0 : 1; render(); });
    }

    load_template().catch(err => { console.error(err); set_status(__('Unable to load the label template.'), true); });

    return {
        refresh: () => load_template(),
        destroy: () => { $(document).off('pointerup.' + ns).off('pointerdown.' + ns); $r.off('keydown.' + ns); },
    };
};
