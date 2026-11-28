frappe.pages['print-label'].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({ parent: wrapper, title: __('Print Label'), single_column: true });
    const $wrapper = $(wrapper);
    const $root = $wrapper.find('.layout-main-section');

    $root.html(`
<style>
.pl-wrap{display:flex;flex-direction:column;gap:14px;max-width:1200px}
.pl-panel{border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg);padding:14px 16px}
.pl-panel.pl-disabled{opacity:.45;pointer-events:none}
.pl-panel-title{font-weight:700;font-size:13px;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px;display:flex;align-items:center;gap:8px}
.pl-panel-title .pl-step{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:var(--primary-color);color:#fff;font-size:11px}
.pl-doctype-select{width:340px;padding:7px 10px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg)}
.pl-side-by-side{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:900px){.pl-side-by-side{grid-template-columns:1fr}}
.pl-cards{display:flex;flex-wrap:wrap;gap:10px}
.pl-card{border:1px solid var(--border-color);border-radius:6px;padding:9px;width:190px;cursor:pointer;background:var(--control-bg)}
.pl-card.selected{border-color:var(--primary-color);box-shadow:0 0 0 1px var(--primary-color)}
.pl-card .pl-card-title{font-weight:600;margin-bottom:2px;font-size:12px}
.pl-card .pl-card-sub{font-size:10px;color:var(--text-muted);margin-bottom:6px}
.pl-card-preview{background:var(--subtle-fg);border-radius:4px;display:flex;align-items:center;justify-content:center;min-height:60px;overflow:hidden}
.pl-card-preview-canvas{position:relative;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.15)}
.pl-filter-row{display:flex;gap:8px;align-items:center;margin-bottom:8px}
.pl-filter-row select{width:220px;padding:6px 8px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg)}
.pl-filter-row input{flex:1;padding:6px 10px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg)}
.pl-doc-search{position:relative}
.pl-doc-search input, .pl-item-search-box input{width:100%;padding:8px 10px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg)}
.pl-doc-results, .pl-item-results{position:absolute;left:0;right:0;top:100%;background:var(--card-bg);border:1px solid var(--border-color);border-radius:5px;max-height:260px;overflow:auto;z-index:50;box-shadow:0 4px 14px rgba(0,0,0,.15)}
.pl-doc-results .pl-doc-row, .pl-item-results .pl-doc-row{padding:7px 10px;cursor:pointer;font-size:13px}
.pl-doc-results .pl-doc-row:hover, .pl-item-results .pl-doc-row:hover{background:var(--control-bg)}
.pl-selected-doc{display:inline-flex;align-items:center;gap:8px;padding:6px 10px;background:var(--control-bg);border-radius:5px;margin-top:8px}
.pl-items-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap}
.pl-items-toolbar input[type=text]{flex:1;min-width:180px;padding:7px 10px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg)}
.pl-item-groups{max-height:420px;overflow:auto;border:1px solid var(--border-color);border-radius:6px}
.pl-item-group{border-bottom:1px solid var(--border-color)}.pl-item-group:last-child{border-bottom:0}.pl-item-group.pl-hidden{display:none}
.pl-item-group-head{display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--subtle-fg)}
.pl-item-group-info{flex:1;min-width:0}
.pl-item-group-title{font-weight:600;font-size:13px}
.pl-item-group-sub{font-size:11px;color:var(--text-muted)}
.pl-item-group-serials{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px 10px 34px}
.pl-serial-chip{display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border:1px solid var(--border-color);border-radius:14px;font-size:11px;background:var(--card-bg);cursor:pointer}
.pl-tag-printed{display:inline-block;padding:1px 6px;border-radius:10px;background:var(--green-100,#e3f6e8);color:var(--green-600,#1c8a3e);font-size:10px}
.pl-tag-status{display:inline-block;padding:1px 6px;border-radius:10px;background:var(--control-bg);font-size:10px}
.pl-reprint-row{display:flex;align-items:center;gap:8px;margin:10px 0}
.pl-reprint-row input[type=text]{flex:1;padding:6px 10px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg)}
.pl-actions{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}
.pl-count{font-size:12px;color:var(--text-muted)}
.pl-row-error{color:var(--red-600,#c0392b);font-size:11px;margin-top:2px}
.pl-item-group.pl-row-incomplete{background:rgba(220,50,50,.05)}
.pl-item-group.pl-row-incomplete .pl-item-group-head{background:rgba(220,50,50,.07)}
.pl-big-action{padding:10px 22px;font-size:14px}
.pl-or-divider{font-size:11px;color:var(--text-muted);text-transform:uppercase;margin:4px 0}
.pl-tabs{display:flex;gap:4px;border-bottom:1px solid var(--border-color);margin-bottom:4px}
.pl-tab-btn{padding:8px 14px;border:none;background:none;cursor:pointer;font-size:13px;color:var(--text-muted);border-bottom:2px solid transparent}
.pl-tab-btn.active{color:var(--text-color);border-bottom-color:var(--primary-color);font-weight:600}
.pl-tab-body{display:none}.pl-tab-body.active{display:flex;flex-direction:column;gap:14px}
</style>
<div class="pl-wrap">
  <div class="pl-panel" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
    <b>${__('Print to')}</b>
    <select class="pl-output pl-doctype-select" style="width:300px">
      <option value="zebra">${__('Zebra printer (Zebra Browser Print)')}</option>
      <option value="pdf">${__('PDF (any normal printer)')}</option>
    </select>
    <span class="pl-output-status text-muted" style="font-size:12px"></span>
  </div>
  <div class="pl-tabs">
    <button type="button" class="pl-tab-btn active" data-tab="doc">${__('Print by Document')}</button>
    <button type="button" class="pl-tab-btn" data-tab="serial">${__('Print by Serial Number')}</button>
  </div>

  <div class="pl-tab-body active" data-tab-body="doc">
    <div class="pl-panel">
      <div class="pl-panel-title"><span class="pl-step">1</span>${__('What are you printing for?')}</div>
      <select class="pl-doctype-select"><option value="">${__('Select a DocType...')}</option></select>
    </div>

    <div class="pl-side-by-side pl-disabled pl-step-2">
      <div class="pl-panel">
        <div class="pl-panel-title"><span class="pl-step">2</span>${__('Choose a label')}</div>
        <div class="pl-cards pl-template-cards"></div>
      </div>
      <div class="pl-panel">
        <div class="pl-panel-title"><span class="pl-step">3</span>${__('Choose the document')}</div>
        <div class="pl-doc-search">
          <input type="text" class="pl-doc-input" placeholder="${__('Search by name...')}">
          <div class="pl-doc-results" style="display:none"></div>
        </div>
        <div class="pl-selected-doc-wrap"></div>
        <div class="pl-filter-rows" style="margin-top:10px"></div>
        <button type="button" class="btn btn-xs btn-default pl-add-filter" style="display:none">${__('Add Filter')}</button>
      </div>
    </div>

    <div class="pl-panel pl-disabled pl-step-4"></div>
  </div>

  <div class="pl-tab-body" data-tab-body="serial">
    <div class="pl-panel">
      <div class="pl-panel-title"><span class="pl-step">1</span>${__('Select an item code')}</div>
      <div class="pl-doc-search pl-item-search-box">
        <input type="text" class="pl-serial-item-input" placeholder="${__('Search item code or name...')}">
        <div class="pl-item-results" style="display:none"></div>
      </div>
      <div class="pl-selected-doc-wrap pl-selected-item-wrap"></div>
    </div>
    <div class="pl-panel pl-disabled pl-step-serials">
      <div class="pl-panel-title"><span class="pl-step">2</span>${__('Select serial numbers to print')}</div>
      <div class="pl-items-toolbar">
        <input type="text" class="pl-serial-search" placeholder="${__('Search serial number...')}">
        <button type="button" class="btn btn-xs btn-default pl-serial-select-all">${__('Select All')}</button>
        <button type="button" class="btn btn-xs btn-default pl-serial-select-none">${__('Select None')}</button>
        <span class="pl-count pl-serial-count"></span>
      </div>
      <div class="pl-item-groups pl-serial-list"></div>
      <div class="pl-reprint-row">
        <input type="text" class="pl-serial-reprint-reason" placeholder="${__('Reason for reprint (required)')}">
      </div>
      <div class="pl-actions">
        <button type="button" class="btn btn-sm btn-primary pl-print-serials">${__('Print / Reprint Selected')}</button>
        <span class="pl-serial-status text-muted"></span>
      </div>
      <div class="text-muted" style="font-size:11px;margin-top:6px">${__('Only serials with earlier print history can be reprinted from here (the original template and printer are reused). For first-time printing, use the Print by Document tab.')}</div>
    </div>
  </div>
</div>`);

    const $r = $root;
    const api = (method, args) => new Promise((resolve, reject) => frappe.call({ method, args: args || {}, callback: r => resolve(r.message), error: reject }));
    const esc = v => frappe.utils.escape_html(String(v == null ? '' : v));

    // ---- Output: Zebra (Browser Print) or PDF ----------------------------
    // One place every Print button goes through, so both outputs behave
    // the same and the status line reports what really happened instead
    // of always saying "Done.".
    const output = () => $r.find('.pl-output').val() || 'zebra';
    async function run_print(ids, options) {
        const fn = output() === 'pdf' ? label_printing.print_job_pdf : label_printing.print_job;
        try {
            return (await fn(null, ids, options)) || {};
        } catch (e) {
            console.error(e);
            const message = (e && e.message) || (e && e.responseJSON && e.responseJSON.exception) || '';
            if (message) frappe.msgprint({ title: __('Printing failed'), indicator: 'red', message: esc(message) });
            return { error: message || 'error' };
        }
    }
    const outcome_text = res => (res && res.error) ? __('Not printed - see the message.') : __('Done.');
    async function check_agent() {
        const $s = $r.find('.pl-output-status');
        if (output() !== 'zebra') return $s.text('');
        $s.text(__('Checking Zebra Browser Print...'));
        try {
            const devices = await label_printing.browser_print.list_devices();
            $s.css('color', '').text(devices.length ? __('Zebra Browser Print is running: {0}', [devices.map(d => d.name).join(', ')]) : __('Zebra Browser Print is running, but no printer was found.'));
        } catch (e) {
            $s.css('color', 'var(--red-600,#c0392b)').text(e.message);
        }
    }
    $r.find('.pl-output').on('change', check_agent);
    check_agent();

    let state = { doctype: null, template: null, doc_name: null, doc_title: null, filters: [], filter_fields: [] };

    // ---- Tabs ---------------------------------------------------------
    $r.find('.pl-tab-btn').on('click', function () {
        const tab = $(this).attr('data-tab');
        $r.find('.pl-tab-btn').removeClass('active'); $(this).addClass('active');
        $r.find('.pl-tab-body').removeClass('active');
        $r.find(`.pl-tab-body[data-tab-body="${tab}"]`).addClass('active');
    });

    function set_step_enabled(sel, enabled) { $r.find(sel).toggleClass('pl-disabled', !enabled); }

    function reset_after_doctype() {
        state.template = null; state.doc_name = null; state.doc_title = null; state.filters = []; state.filter_fields = [];
        $r.find('.pl-template-cards').empty();
        $r.find('.pl-selected-doc-wrap').empty();
        $r.find('.pl-doc-input').val('');
        $r.find('.pl-filter-rows').empty();
        $r.find('.pl-add-filter').hide();
        $r.find('.pl-step-4').empty().addClass('pl-disabled');
        set_step_enabled('.pl-step-2', false);
    }

    async function maybe_show_step4() {
        if (!state.template || !state.doc_name) { $r.find('.pl-step-4').empty().addClass('pl-disabled'); return; }
        await load_step4();
    }

    // ---- Step 1: DocType ------------------------------------------------
    async function load_doctypes() {
        const doctypes = await api('label_printing.api.get_printable_doctypes');
        const $select = $r.find('.pl-doctype-select');
        doctypes.forEach(dt => $select.append($('<option>').val(dt).text(__(dt))));
    }
    $r.find('.pl-doctype-select').on('change', function () {
        state.doctype = $(this).val() || null;
        reset_after_doctype();
        if (!state.doctype) return;
        set_step_enabled('.pl-step-2', true);
        load_templates();
    });

    // ---- Step 2: Template (with direct inline preview) --------------------
    async function load_templates() {
        const templates = await api('label_printing.api.get_print_buttons', { doctype: state.doctype });
        const $cards = $r.find('.pl-template-cards').empty();
        if (!templates.length) {
            $cards.append(`<div class="text-muted">${__('No Active Label Template exists yet for {0}.', [esc(state.doctype)])} <a href="/app/label-template/new">${__('Create one')}</a></div>`);
            return;
        }
        templates.forEach(t => {
            const card = $(`<div class="pl-card" data-name="${esc(t.name)}">
                <div class="pl-card-title">${esc(t.print_button_label || t.name)}</div>
                <div class="pl-card-sub">${t.source_child_table ? __('Per item / serial number') : __('One label per document')}</div>
                <div class="pl-card-preview"></div>
            </div>`);
            card.on('click', async function () {
                $cards.find('.pl-card').removeClass('selected');
                card.addClass('selected');
                state.template = t;
                state.filters = [];
                await load_filter_fields();
                await maybe_show_step4();
            });
            $cards.append(card);
            render_mini_preview(card.find('.pl-card-preview'), t.name, null);
        });
    }

    async function render_mini_preview($container, template_name, row) {
        const tpl = await api('frappe.client.get', { doctype: 'Label Template', name: template_name });
        const pw = flt(tpl.label_width_mm) || 50, ph = flt(tpl.label_height_mm) || 30;
        const scale = Math.max(1.1, Math.min(3, 170 / Math.max(1, pw)));
        const canvas = $(`<div class="pl-card-preview-canvas" style="width:${pw * scale}px;height:${ph * scale}px"></div>`);
        $container.empty().append(canvas);
        (tpl.objects || []).forEach(o => {
            let value = o.fixed_text;
            if (!value && o.fieldname) {
                const real = row ? row[o.fieldname] : undefined;
                value = (real === undefined || real === null || real === '') ? '{{ ' + o.fieldname + ' }}' : String(real);
            }
            value = value || (o.object_type || '');
            const el = $('<div></div>').css({
                position: 'absolute', left: flt(o.x_mm) * scale, top: flt(o.y_mm) * scale,
                width: Math.max(3, flt(o.width_mm || 10) * scale), height: Math.max(3, flt(o.height_mm || 6) * scale),
                fontSize: Math.max(5, flt(o.font_size || 28) / 4) + 'px', overflow: 'hidden', display: 'flex', alignItems: 'center',
                border: ['Rectangle'].includes(o.object_type) ? '1px solid #222' : 'none',
                borderTop: o.object_type === 'Line' ? '1px solid #222' : 'none',
            }).text(['Line', 'Rectangle'].includes(o.object_type) ? '' : value);
            canvas.append(el);
        });
        return tpl;
    }

    // ---- Filters (scoped to fields the chosen template actually uses) -----
    async function load_filter_fields() {
        state.filter_fields = await api('label_printing.api.get_template_filter_fields', { template: state.template.name });
        $r.find('.pl-add-filter').toggle(!!state.filter_fields.length);
        render_filter_rows();
    }
    function render_filter_rows() {
        const $rows = $r.find('.pl-filter-rows').empty();
        if (!state.filter_fields.length) return;
        (state.filters.length ? state.filters : []).forEach((f, idx) => {
            const $row = $(`<div class="pl-filter-row" data-idx="${idx}">
                <select class="pl-filter-field"><option value="">${__('Select field...')}</option>${state.filter_fields.map(fld => `<option value="${esc(fld.value)}" data-scope="${fld.scope}" data-child="${esc(fld.child_doctype || '')}" ${fld.value === f[0] ? 'selected' : ''}>${esc(fld.label)}${fld.scope === 'child' ? ' (' + __('item') + ')' : ''}</option>`).join('')}</select>
                <input type="text" class="pl-filter-value" placeholder="${__('Value contains...')}" value="${esc(f[1] || '')}">
                <button type="button" class="btn btn-xs btn-default pl-remove-filter">${__('Remove')}</button>
            </div>`);
            $row.find('.pl-remove-filter').on('click', () => { state.filters.splice(idx, 1); render_filter_rows(); run_doc_search(); });
            $rows.append($row);
        });
    }
    $r.find('.pl-add-filter').on('click', () => { state.filters.push(['', '', 'parent', null]); render_filter_rows(); });
    function collect_filters() {
        state.filters = $r.find('.pl-filter-row').map(function () {
            const $opt = $(this).find('.pl-filter-field option:selected');
            return [$opt.val(), $(this).find('.pl-filter-value').val(), $opt.attr('data-scope') || 'parent', $opt.attr('data-child') || null];
        }).get().filter(f => f[0] && f[1]);
    }
    $r.on('change', '.pl-filter-field', () => { collect_filters(); run_doc_search(); });
    $r.on('input', '.pl-filter-value', frappe.utils.debounce(() => { collect_filters(); run_doc_search(); }, 400));

    // ---- Step 3: Document -------------------------------------------------
    let doc_search_timer = null;
    async function run_doc_search() {
        if (!state.doctype) return;
        const txt = $r.find('.pl-doc-input').val();
        const results = await api('label_printing.api.search_documents', { doctype: state.doctype, txt, filters: state.filters });
        const $box = $r.find('.pl-doc-results').empty().show();
        if (!results.length) { $box.append(`<div class="pl-doc-row text-muted">${__('No matches')}</div>`); return; }
        results.forEach(row => {
            const label = row.title && row.title !== row.name ? `${esc(row.name)} — ${esc(row.title)}` : esc(row.name);
            const $row = $(`<div class="pl-doc-row">${label}</div>`);
            $row.on('click', () => select_document(row.name, row.title));
            $box.append($row);
        });
    }
    $r.find('.pl-doc-input').on('input', function () { clearTimeout(doc_search_timer); doc_search_timer = setTimeout(run_doc_search, 250); });
    $r.find('.pl-doc-input').on('focus', function () { if (state.doctype) run_doc_search(); });
    $(document).on('click', function (e) {
        if (!$(e.target).closest('.pl-doc-search').length) $r.find('.pl-doc-results, .pl-item-results').hide();
    });

    async function select_document(name, title) {
        state.doc_name = name; state.doc_title = title;
        $r.find('.pl-doc-results').hide();
        $r.find('.pl-doc-input').val('');
        $r.find('.pl-selected-doc-wrap').html(`<span class="pl-selected-doc">${esc(name)}${title && title !== name ? ' — ' + esc(title) : ''} <a href="#" class="pl-change-doc">${__('change')}</a></span>`);
        $r.find('.pl-change-doc').on('click', (e) => { e.preventDefault(); state.doc_name = null; state.doc_title = null; $r.find('.pl-selected-doc-wrap').empty(); maybe_show_step4(); });
        await maybe_show_step4();
    }

    // ---- Step 4: Items / Copies (shown once BOTH template + document are chosen) --
    async function load_step4() {
        const $panel = $r.find('.pl-step-4').removeClass('pl-disabled').empty();
        try {
            const printed = await api('label_printing.api.get_reprint_candidates', { source_doctype: state.doctype, source_name: state.doc_name });
            const printed_set = new Set(printed || []);
            if (state.template.source_child_table) await render_item_table($panel, printed_set);
            else await render_document_level($panel);
        } catch (e) {
            console.error(e);
            $panel.html(`<div class="pl-panel-title"><span class="pl-step">4</span>${__('Print labels')}</div>
                <div style="color:var(--red-600,#c0392b);white-space:pre-wrap">${__('Could not load this step.')}\n\n${esc(e && (e.message || e.responseText) || e)}</div>`);
        }
    }

    async function render_item_table($panel, printed_set) {
        $panel.append(`<div class="pl-panel-title"><span class="pl-step">4</span>${__('Print labels')}</div>`);
        const doc = await api('frappe.client.get', { doctype: state.doctype, name: state.doc_name });
        const template_fields = await api('label_printing.api.get_template_filter_fields', { template: state.template.name });
        const rows = doc[state.template.source_child_table] || [];
        const groups = [];
        const unresolved = [];

        // A field mapped on the label but empty on this row/document will
        // print as a blank on the physical label, so flag it up front rather
        // than letting the operator discover it after printing.
        function missing_fields_for(row) {
            return template_fields.filter(f => {
                const value = f.scope === 'child' ? row[f.value] : doc[f.value];
                return value === undefined || value === null || value === '';
            }).map(f => f.label);
        }

        for (const row of rows) {
            const ids = await label_printing.resolve_row_identities(row, state.doc_name);
            if (!ids.length) {
                if (label_printing.row_is_serial_tracked(row)) unresolved.push(row.item_code || row.item || ('#' + row.idx));
                continue;
            }
            const missing = missing_fields_for(row);
            groups.push({
                row, ids, missing,
                item_code: row.item_code || row.item || '',
                item_name: row.item_name || '',
                warehouse: row.warehouse || row.t_warehouse || row.s_warehouse || row.set_warehouse || '',
                qty: row.qty !== undefined ? row.qty : '',
                uom: row.uom || row.stock_uom || '',
            });
        }
        if (unresolved.length) {
            $panel.append(`<div class="pl-row-error" style="margin-bottom:8px">${__('Could not read serial numbers for: {0}. Check that the Serial and Batch Bundle on those rows actually contains serial entries.', [esc(unresolved.join(', '))])}</div>`);
        }
        if (!groups.length) { $panel.append(`<div class="text-muted">${__('No serial numbers / rows found on this document.')}</div>`); return; }

        const incomplete_count = groups.filter(g => g.missing.length).length;
        if (incomplete_count) {
            $panel.append(`<div class="pl-row-error" style="margin-bottom:8px">${__('{0} of {1} rows are missing values for fields used in this label. They are listed in red below and are left unselected by default.', [incomplete_count, groups.length])}</div>`);
        }

        $panel.append(`
            <div class="pl-mode-toggle" style="margin-bottom:10px">
                <button type="button" class="btn btn-xs btn-primary pl-mode-all">${__('All Items')}</button>
                <button type="button" class="btn btn-xs btn-default pl-mode-one">${__('One Row at a Time')}</button>
            </div>
            <div class="pl-mode-body pl-mode-body-all"></div>
            <div class="pl-mode-body pl-mode-body-one" style="display:none"></div>
        `);
        $panel.find('.pl-mode-all').on('click', function () {
            $panel.find('.pl-mode-all').addClass('btn-primary'); $panel.find('.pl-mode-one').removeClass('btn-primary');
            $panel.find('.pl-mode-body-all').show(); $panel.find('.pl-mode-body-one').hide();
        });
        $panel.find('.pl-mode-one').on('click', function () {
            $panel.find('.pl-mode-one').addClass('btn-primary'); $panel.find('.pl-mode-all').removeClass('btn-primary');
            $panel.find('.pl-mode-body-one').show(); $panel.find('.pl-mode-body-all').hide();
        });

        async function print_groups(group_ids_map, reprint, reason, copies) {
            copies = Math.max(1, cint(copies) || 1);
            const $status = $panel.find('.pl-print-status2, .pl-print-status-one');
            let res = {};
            outer: for (const gidx of Object.keys(group_ids_map)) {
                const group = groups[gidx];
                for (let c = 0; c < copies; c++) {
                    $status.text(__('Printing {0}...', [group.item_code || group.row.idx]));
                    res = await run_print(group_ids_map[gidx], {
                        source_doctype: state.doctype, source_name: state.doc_name, row: group.row,
                        child_table: state.template.source_child_table, template: state.template.name,
                        printer: state.template.printer, reprint, reprint_reason: reason,
                    });
                    if (res.error) break outer; // don't keep creating jobs against a printer that isn't working
                }
            }
            $status.text(outcome_text(res));
            return res;
        }

        // ---- Mode: All Items (bulk, grouped, select-all-by-default) --------
        const $all = $panel.find('.pl-mode-body-all');
        $all.append(`
            <div class="pl-items-toolbar">
                <input type="text" class="pl-item-search" placeholder="${__('Filter by item, warehouse or serial number...')}">
                <select class="pl-row-filter" style="padding:7px 10px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg)">
                    <option value="all">${__('All rows')}</option>
                    <option value="complete">${__('Only rows with all values')}</option>
                    <option value="incomplete">${__('Only rows missing values')}</option>
                    <option value="unprinted">${__('Only not-yet-printed')}</option>
                </select>
                <button type="button" class="btn btn-xs btn-default pl-select-all">${__('Select All')}</button>
                <button type="button" class="btn btn-xs btn-default pl-select-none">${__('Select None')}</button>
                <span class="pl-count"></span>
            </div>
            <div class="pl-item-groups"></div>
            <div class="pl-reprint-row">
                <label><input type="checkbox" class="pl-is-reprint"> ${__('This is a reprint (damaged label)')}</label>
                <input type="text" class="pl-reprint-reason" placeholder="${__('Reason (required for reprint)')}" style="display:none">
            </div>
            <div class="pl-actions">
                <button type="button" class="btn btn-sm btn-primary pl-print-selected">${__('Print Selected')}</button>
                <span class="pl-print-status2 text-muted"></span>
            </div>
        `);
        const $groups = $all.find('.pl-item-groups');
        groups.forEach((group, gidx) => {
            const printed_count = group.ids.filter(id => printed_set.has(id)).length;
            const has_missing = group.missing.length > 0;
            const $group = $(`<div class="pl-item-group${has_missing ? ' pl-row-incomplete' : ''}" data-gidx="${gidx}" data-complete="${has_missing ? '0' : '1'}" data-printed="${printed_count ? '1' : '0'}" data-search="${esc((group.item_code + ' ' + group.item_name + ' ' + group.warehouse + ' ' + group.ids.join(' ')).toLowerCase())}">
                <div class="pl-item-group-head">
                    <label><input type="checkbox" class="pl-group-check"${has_missing ? '' : ' checked'}></label>
                    <div class="pl-item-group-info">
                        <div class="pl-item-group-title">${esc(group.item_code)}${group.item_name && group.item_name !== group.item_code ? ' — ' + esc(group.item_name) : ''}</div>
                        <div class="pl-item-group-sub">${group.warehouse ? esc(group.warehouse) + ' · ' : ''}${group.qty !== '' ? __('Qty') + ' ' + esc(group.qty) + (group.uom ? ' ' + esc(group.uom) : '') + ' · ' : ''}${__('{0} serial number(s)', [group.ids.length])}${printed_count ? ' · ' + __('{0} already printed', [printed_count]) : ''}</div>
                        ${has_missing ? `<div class="pl-row-error">${__('Missing values for: {0}', [esc(group.missing.join(', '))])}</div>` : ''}
                    </div>
                    <button type="button" class="btn btn-xs btn-default pl-group-print">${__('Print This Item')}</button>
                </div>
                <div class="pl-item-group-serials"></div>
            </div>`);
            const $serials = $group.find('.pl-item-group-serials');
            group.ids.forEach((id, sidx) => {
                const already = printed_set.has(id);
                $serials.append(`<label class="pl-serial-chip"><input type="checkbox" class="pl-serial-check" data-gidx="${gidx}" data-sidx="${sidx}"${has_missing ? '' : ' checked'}> ${esc(id)} ${already ? `<span class="pl-tag-printed">${__('printed')}</span>` : ''}</label>`);
            });
            $group.find('.pl-group-print').on('click', async (e) => { e.stopPropagation(); await print_groups({ [gidx]: group.ids }, false, null, 1); await load_step4(); });
            $group.find('.pl-group-check').on('change', function () { $group.find('.pl-serial-check').prop('checked', $(this).is(':checked')); update_count(); });
            $groups.append($group);
        });
        function all_checkboxes() { return $all.find('.pl-serial-check'); }
        function update_count() {
            all_checkboxes().each(function () {
                const group = $(this).closest('.pl-item-group');
                group.find('.pl-group-check').prop('checked', !group.find('.pl-serial-check:not(:checked)').length);
            });
            $all.find('.pl-count').text(__('{0} of {1} selected', [all_checkboxes().filter(':checked').length, all_checkboxes().length]));
        }
        all_checkboxes().on('change', update_count);

        function apply_row_filter() {
            const q = $all.find('.pl-item-search').val().toLowerCase().trim();
            const mode = $all.find('.pl-row-filter').val();
            let visible = 0;
            $groups.find('.pl-item-group').each(function () {
                const $g = $(this);
                let hide = !!q && $g.attr('data-search').indexOf(q) === -1;
                if (!hide && mode === 'complete') hide = $g.attr('data-complete') !== '1';
                if (!hide && mode === 'incomplete') hide = $g.attr('data-complete') !== '0';
                if (!hide && mode === 'unprinted') hide = $g.attr('data-printed') === '1';
                $g.toggleClass('pl-hidden', hide);
                if (!hide) visible++;
            });
            $all.find('.pl-filter-info').remove();
            const total = $groups.find('.pl-item-group').length;
            if (visible < total) {
                $all.find('.pl-items-toolbar').after(`<div class="pl-filter-info text-muted" style="font-size:11px;margin-bottom:6px">${__('Showing {0} of {1} rows', [visible, total])}</div>`);
            }
        }
        $all.find('.pl-select-all').on('click', () => { $groups.find('.pl-item-group:not(.pl-hidden) .pl-serial-check').prop('checked', true); update_count(); });
        $all.find('.pl-select-none').on('click', () => { all_checkboxes().prop('checked', false); update_count(); });
        $all.find('.pl-item-search').on('input', apply_row_filter);
        $all.find('.pl-row-filter').on('change', apply_row_filter);
        $all.find('.pl-is-reprint').on('change', function () { $all.find('.pl-reprint-reason').toggle($(this).is(':checked')); });
        $all.find('.pl-print-selected').on('click', async function () {
            const reprint = $all.find('.pl-is-reprint').is(':checked');
            const reason = $all.find('.pl-reprint-reason').val();
            if (reprint && !reason) return frappe.msgprint(__('Enter a reason for the reprint.'));
            const selected = all_checkboxes().filter(':checked').map(function () { return { gidx: $(this).attr('data-gidx'), sidx: $(this).attr('data-sidx') }; }).get();
            if (!selected.length) return frappe.msgprint(__('Select at least one serial number.'));
            const by_group = {};
            selected.forEach(s => (by_group[s.gidx] = by_group[s.gidx] || []).push(groups[s.gidx].ids[s.sidx]));
            $(this).prop('disabled', true);
            await print_groups(by_group, reprint, reason, 1);
            $(this).prop('disabled', false);
            await load_step4();
        });
        update_count();

        // ---- Mode: One Row at a Time -----------------------------------
        // Pick a row from the dropdown, see every field the template maps
        // with its actual value (all pre-selected), set copies, print --
        // then pick the next row and repeat.
        const $one = $panel.find('.pl-mode-body-one');
        $one.append(`
            <div class="lp-field" style="max-width:360px"><label>${__('Select a row / item')}</label><select class="pl-row-select"><option value="">${__('Choose...')}</option></select></div>
            <div class="pl-row-detail"></div>
        `);
        const $rowSelect = $one.find('.pl-row-select');
        groups.forEach((group, gidx) => {
            $rowSelect.append($('<option>').val(gidx).text(`${group.item_code}${group.item_name && group.item_name !== group.item_code ? ' — ' + group.item_name : ''} (${group.ids.length} ${__('serial(s)')})${group.missing.length ? '  ⚠ ' + __('missing values') : ''}`));
        });
        $rowSelect.on('change', function () {
            const gidx = $(this).val();
            const $detail = $one.find('.pl-row-detail').empty();
            if (gidx === '') return;
            const group = groups[gidx];
            if (group.missing.length) {
                $detail.append(`<div class="pl-row-error" style="margin-top:10px">${__('This row is missing values for: {0}. Those areas will print blank.', [esc(group.missing.join(', '))])}</div>`);
            }
            $detail.append(`<div class="pl-panel-title" style="margin-top:10px">${__('Values for this row')}</div>`);
            $detail.append(`<div class="pl-item-groups" style="max-height:220px"></div>`);
            const $vals = $detail.find('.pl-item-groups');
            template_fields.forEach(f => {
                const value = f.scope === 'child' ? group.row[f.value] : doc[f.value];
                const empty = value === undefined || value === null || value === '';
                $vals.append(`<div class="pl-item-group${empty ? ' pl-row-incomplete' : ''}"><div class="pl-item-group-head" style="background:none"><div class="pl-item-group-info"><div class="pl-item-group-title" style="font-size:12px">${esc(f.label)}</div><div class="${empty ? 'pl-row-error' : 'pl-item-group-sub'}">${empty ? __('(no value)') : esc(value)}</div></div></div></div>`);
            });
            $detail.append(`<div class="pl-panel-title" style="margin-top:10px">${__('Serial numbers')}</div>`);
            $detail.append(`<div class="pl-item-group-serials" style="padding-left:0"></div>`);
            const $serials2 = $detail.find('.pl-item-group-serials');
            group.ids.forEach((id, sidx) => {
                const already = printed_set.has(id);
                $serials2.append(`<label class="pl-serial-chip"><input type="checkbox" class="pl-one-serial-check" data-sidx="${sidx}" checked> ${esc(id)} ${already ? `<span class="pl-tag-printed">${__('printed')}</span>` : ''}</label>`);
            });
            $detail.append(`
                <div class="lp-field" style="max-width:160px;margin-top:10px"><label>${__('Number of Copies')}</label><input type="number" class="pl-one-copies" value="1" min="1"></div>
                <div class="pl-reprint-row">
                    <label><input type="checkbox" class="pl-one-is-reprint"> ${__('This is a reprint (damaged label)')}</label>
                    <input type="text" class="pl-one-reprint-reason" placeholder="${__('Reason (required for reprint)')}" style="display:none">
                </div>
                <div class="pl-actions">
                    <button type="button" class="btn btn-sm btn-primary pl-print-one-row">${__('Print This Row')}</button>
                    <span class="pl-print-status-one text-muted"></span>
                </div>
            `);
            $detail.find('.pl-one-is-reprint').on('change', function () { $detail.find('.pl-one-reprint-reason').toggle($(this).is(':checked')); });
            $detail.find('.pl-print-one-row').on('click', async function () {
                const reprint = $detail.find('.pl-one-is-reprint').is(':checked');
                const reason = $detail.find('.pl-one-reprint-reason').val();
                if (reprint && !reason) return frappe.msgprint(__('Enter a reason for the reprint.'));
                const selected_ids = $detail.find('.pl-one-serial-check:checked').map(function () { return group.ids[$(this).attr('data-sidx')]; }).get();
                if (!selected_ids.length) return frappe.msgprint(__('Select at least one serial number.'));
                const copies = $detail.find('.pl-one-copies').val();
                $(this).prop('disabled', true);
                const res = await print_groups({ [gidx]: selected_ids }, reprint, reason, copies);
                $(this).prop('disabled', false);
                if (res && res.error) return;
                // Deliberately do not reload/reset the whole step here -- the
                // point is to let the user immediately pick the next row from
                // the same dropdown and repeat, per the described workflow.
                frappe.show_alert({ message: __('Printed. Pick the next row to continue.'), indicator: 'green' });
            });
        });
    }

    async function render_document_level($panel) {
        $panel.append(`<div class="pl-panel-title"><span class="pl-step">4</span>${__('Print')}</div>`);
        const preview_wrap = $('<div class="pl-card-preview" style="margin-bottom:10px;min-height:110px"></div>');
        $panel.append(preview_wrap);
        const doc = await api('frappe.client.get', { doctype: state.doctype, name: state.doc_name });
        render_mini_preview(preview_wrap, state.template.name, doc);

        $panel.append(`
            <div class="pl-actions">
                <button type="button" class="btn btn-primary pl-big-action pl-print-one">${__('Print This Label')}</button>
                <span class="pl-print-status text-muted"></span>
            </div>
            <div class="pl-or-divider">${__('or print multiple copies (e.g. several cartons)')}</div>
            <div class="pl-field" style="max-width:220px"><label>${__('Number of Labels')}</label><input type="number" class="pl-copies" value="1" min="1"></div>
            <div class="pl-reprint-row">
                <label><input type="checkbox" class="pl-is-reprint"> ${__('This is a reprint (damaged label)')}</label>
                <input type="text" class="pl-reprint-reason" placeholder="${__('Reason (required for reprint)')}" style="display:none">
            </div>
            <div class="pl-actions">
                <button type="button" class="btn btn-sm btn-default pl-print-doc">${__('Print (using Number of Labels above)')}</button>
                <span class="pl-print-status2 text-muted"></span>
            </div>
        `);
        $panel.find('.pl-is-reprint').on('change', function () { $panel.find('.pl-reprint-reason').toggle($(this).is(':checked')); });

        async function do_print(n) {
            const reprint = $panel.find('.pl-is-reprint').is(':checked');
            const reason = $panel.find('.pl-reprint-reason').val();
            if (reprint && !reason) return frappe.msgprint(__('Enter a reason for the reprint.'));
            const ids = n === 1 ? [state.doc_name] : Array.from({ length: n }, (_, i) => `${state.doc_name}-${i + 1}`);
            const $status = $panel.find('.pl-print-status, .pl-print-status2').text(__('Printing...'));
            const res = await run_print(ids, {
                source_doctype: state.doctype, source_name: state.doc_name,
                template: state.template.name, printer: state.template.printer,
                reprint, reprint_reason: reason,
            });
            $status.text(outcome_text(res));
        }
        $panel.find('.pl-print-one').on('click', () => do_print(1));
        $panel.find('.pl-print-doc').on('click', () => do_print(Math.max(1, cint($panel.find('.pl-copies').val()) || 1)));
    }

    // ---- Tab 2: Print by Serial Number (item code first) -------------------
    let item_search_timer = null;
    let serial_state = { item_code: null, serials: [] };
    $r.find('.pl-serial-item-input').on('input', function () {
        clearTimeout(item_search_timer);
        item_search_timer = setTimeout(run_item_search, 250);
    });
    $r.find('.pl-serial-item-input').on('focus', run_item_search);
    async function run_item_search() {
        const txt = $r.find('.pl-serial-item-input').val();
        const results = await api('label_printing.api.search_items', { txt });
        const $box = $r.find('.pl-item-results').empty().show();
        if (!results.length) { $box.append(`<div class="pl-doc-row text-muted">${__('No matching serialized items')}</div>`); return; }
        results.forEach(row => {
            const $row = $(`<div class="pl-doc-row">${esc(row.item_code)}${row.item_name && row.item_name !== row.item_code ? ' — ' + esc(row.item_name) : ''}</div>`);
            $row.on('click', () => select_serial_item(row.item_code));
            $box.append($row);
        });
    }
    async function select_serial_item(item_code) {
        serial_state.item_code = item_code;
        $r.find('.pl-item-results').hide();
        $r.find('.pl-serial-item-input').val('');
        $r.find('.pl-selected-item-wrap').html(`<span class="pl-selected-doc">${esc(item_code)} <a href="#" class="pl-change-item">${__('change')}</a></span>`);
        $r.find('.pl-change-item').on('click', (e) => { e.preventDefault(); serial_state.item_code = null; $r.find('.pl-selected-item-wrap').empty(); set_step_enabled('.pl-step-serials', false); });
        set_step_enabled('.pl-step-serials', true);
        await load_serials_for_item();
    }
    async function load_serials_for_item() {
        const serials = await api('label_printing.api.get_serials_for_item', { item_code: serial_state.item_code });
        serial_state.serials = serials || [];
        const $list = $r.find('.pl-serial-list').empty();
        if (!serial_state.serials.length) { $list.append(`<div class="text-muted" style="padding:8px">${__('No serial numbers found for this item.')}</div>`); return; }

        const $previewSlot = $('<div class="pl-card-preview" style="margin-bottom:10px;min-height:70px;max-width:320px"></div>');
        $list.before($previewSlot);
        let preview_shown = false;

        // Cap enrichment lookups so a very long serial list doesn't fire
        // dozens of calls; still shows the full list either way.
        const enrich_limit = 40;
        for (let idx = 0; idx < serial_state.serials.length; idx++) {
            const s = serial_state.serials[idx];
            let source = null;
            if (idx < enrich_limit) {
                try { source = await api('label_printing.print_api.find_reprint_source', { serial_no: s.name }); } catch (e) { source = null; }
            }
            s._source = source;
            if (source && !preview_shown) {
                preview_shown = true;
                render_mini_preview($previewSlot, source.template, null);
            }
            const $row = $(`<div class="pl-item-group" data-idx="${idx}" data-search="${esc(s.name.toLowerCase())}">
                <div class="pl-item-group-head">
                    <label><input type="checkbox" class="pl-serial-item-check" data-idx="${idx}"></label>
                    <div class="pl-item-group-info">
                        <div class="pl-item-group-title">${esc(s.name)}</div>
                        <div class="pl-item-group-sub">${s.warehouse ? esc(s.warehouse) + ' · ' : ''}<span class="pl-tag-status">${esc(s.status || '')}</span>${source ? ' · ' + __('has print history') : ''}</div>
                    </div>
                    <button type="button" class="btn btn-xs btn-default pl-serial-values-toggle" data-idx="${idx}" ${source ? '' : 'disabled'}>${__('Values')}</button>
                </div>
                <div class="pl-serial-values" data-idx="${idx}" style="display:none;padding:8px 10px 10px 34px"></div>
            </div>`);
            $list.append($row);
        }
        $list.find('.pl-serial-values-toggle').on('click', async function () {
            const idx = $(this).attr('data-idx');
            const $box = $list.find(`.pl-serial-values[data-idx="${idx}"]`);
            if ($box.is(':visible')) { $box.hide(); return; }
            if (!$box.data('loaded')) {
                const s = serial_state.serials[idx];
                const fields = await api('label_printing.api.get_template_filter_fields', { template: s._source.template });
                const source_doc = await api('frappe.client.get', { doctype: s._source.source_doctype, name: s._source.source_name });
                fields.forEach(f => {
                    let value = source_doc[f.value];
                    if (f.scope === 'child' && Array.isArray(source_doc[f.child_doctype])) { /* best-effort: parent-level lookup only here */ }
                    $box.append(`<div style="font-size:11px;margin-bottom:2px"><b>${esc(f.label)}:</b> ${esc(value === undefined || value === null || value === '' ? '—' : value)}</div>`);
                });
                $box.data('loaded', true);
            }
            $box.show();
        });
        update_serial_count();
    }
    function all_serial_checks() { return $r.find('.pl-serial-item-check'); }
    function update_serial_count() { $r.find('.pl-serial-count').text(__('{0} selected', [all_serial_checks().filter(':checked').length])); }
    $r.on('change', '.pl-serial-item-check', update_serial_count);
    $r.find('.pl-serial-select-all').on('click', () => { $r.find('.pl-item-group:not(.pl-hidden) .pl-serial-item-check').prop('checked', true); update_serial_count(); });
    $r.find('.pl-serial-select-none').on('click', () => { all_serial_checks().prop('checked', false); update_serial_count(); });
    $r.find('.pl-serial-search').on('input', function () {
        const q = $(this).val().toLowerCase().trim();
        $r.find('.pl-serial-list .pl-item-group').each(function () { $(this).toggleClass('pl-hidden', !!q && $(this).attr('data-search').indexOf(q) === -1); });
    });
    $r.find('.pl-print-serials').on('click', async function () {
        const reason = $r.find('.pl-serial-reprint-reason').val();
        if (!reason) return frappe.msgprint(__('Enter a reason for the reprint.'));
        const selected_idx = all_serial_checks().filter(':checked').map(function () { return $(this).attr('data-idx'); }).get();
        if (!selected_idx.length) return frappe.msgprint(__('Select at least one serial number.'));
        const $status = $r.find('.pl-serial-status');
        let skipped = 0;
        for (const idx of selected_idx) {
            const serial_no = serial_state.serials[idx].name;
            $status.text(__('Looking up {0}...', [serial_no]));
            let source;
            try { source = await api('label_printing.print_api.find_reprint_source', { serial_no }); }
            catch (e) { source = null; }
            if (!source) { skipped++; continue; }
            $status.text(__('Printing {0}...', [serial_no]));
            const res = await run_print([serial_no], {
                source_doctype: source.source_doctype, source_name: source.source_name,
                template: source.template, printer: source.printer,
                reprint: true, reprint_reason: reason,
            });
            if (res.error) { $status.text(outcome_text(res)); return; }
        }
        $status.text(skipped ? __('Done. {0} serial(s) had no print history and were skipped.', [skipped]) : __('Done.'));
    });

    // ---- Quick Reprint (kept accessible from the By Serial Number tab) ----
    // Handled inline above via Print by Serial Number's reprint flow.

    // Opened from a document's Labels button (see label_printing.js):
    // jump straight to that DocType + template + document.
    wrapper.pl_preselect = async function (opts) {
        if (!opts || !opts.doctype) return;
        await doctypes_loaded;
        const $select = $r.find('.pl-doctype-select');
        if (!$select.find('option').filter(function () { return this.value === opts.doctype; }).length) return;
        $select.val(opts.doctype);
        state.doctype = opts.doctype;
        reset_after_doctype();
        set_step_enabled('.pl-step-2', true);
        await load_templates();
        if (opts.template) $r.find('.pl-template-cards .pl-card').filter(function () { return $(this).attr('data-name') === opts.template; }).trigger('click');
        if (opts.doc_name) await select_document(opts.doc_name, null);
    };

    const doctypes_loaded = load_doctypes();
};

frappe.pages['print-label'].on_page_show = function (wrapper) {
    const opts = frappe.route_options;
    if (opts && opts.doctype && wrapper.pl_preselect) {
        frappe.route_options = null;
        wrapper.pl_preselect(opts);
    }
};
