// The shared scripts are embedded from source so this page never depends on cached /assets files.
{% include "label_printing/public/js/label_printing.js" %}
{% include "label_printing/public/js/browser_print.js" %}
{% include "label_printing/public/js/label_render.js" %}

// Print Label tool.
//
// Layout: choices on the left (document type, label, document), a live
// label preview and the list of labels on the right, and ONE action bar
// pinned to the bottom (count, reprint, output, Print) that every print
// goes through -- for both tabs.
frappe.pages['print-label'].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({ parent: wrapper, title: __('Print Label'), single_column: true });
    const $root = $(wrapper).find('.layout-main-section');
    page.set_secondary_action(__('Label Printing Home'), () => frappe.set_route('label-printing-home'));

    // This page needs the app's shared scripts. If the site is still serving
    // old ones (after an update without clear-cache / build / restart, or a
    // browser cache), say exactly that instead of failing in odd places.
    const lp = window.label_printing || {};
    const stale = ['print_job', 'make_ids', 'fetch_layout', 'draw_label'].filter(k => typeof lp[k] !== 'function')
        .concat(lp.browser_print && typeof lp.browser_print.list_devices === 'function' ? [] : ['browser_print']);
    if (stale.length) {
        $root.html(`<div style="max-width:760px;padding:16px;border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg)">
            <h5>${__('Label Printing was updated, but this site is still serving old scripts')}</h5>
            <p>${__('On the server, run these, then press Ctrl+Shift+R in the browser:')}</p>
            <pre>bench --site ${frappe.boot.sitename || '&lt;site&gt;'} clear-cache
bench build --app label_printing
bench restart</pre>
            <p class="text-muted">${__('Missing: {0}', [stale.join(', ')])}</p></div>`);
        return;
    }

    $root.html(`
<style>
.pl-wrap{display:flex;flex-direction:column;gap:14px;max-width:1280px}
.pl-top{display:flex;align-items:flex-end;gap:12px;border-bottom:1px solid var(--border-color);flex-wrap:wrap}
.pl-tabs{display:flex;gap:4px;flex:1}
.pl-tab-btn{padding:8px 14px;border:none;background:none;cursor:pointer;font-size:13px;color:var(--text-muted);border-bottom:2px solid transparent}
.pl-tab-btn.active{color:var(--text-color);border-bottom-color:var(--primary-color);font-weight:600}
.pl-agent{font-size:12px;color:var(--text-muted);padding-bottom:8px;display:flex;align-items:center;gap:6px;max-width:520px}
.pl-agent .pl-dot{width:8px;height:8px;border-radius:50%;background:var(--gray-400,#aaa);flex:none}
.pl-agent.ok .pl-dot{background:var(--green-500,#28a745)}.pl-agent.bad .pl-dot{background:var(--red-500,#e24c4c)}
.pl-agent.bad{color:var(--red-600,#c0392b)}
.pl-tab-body{display:none}.pl-tab-body.active{display:block}
.pl-cols{display:grid;grid-template-columns:320px minmax(0,1fr);gap:14px;align-items:start}
@media(max-width:900px){.pl-cols{grid-template-columns:minmax(0,1fr)}}
.pl-col{display:flex;flex-direction:column;gap:14px;min-width:0}
.pl-panel{border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg);padding:14px 16px;min-width:0}
.pl-disabled{opacity:.45;pointer-events:none}
.pl-label{font-size:12px;font-weight:600;color:var(--text-muted);margin:0 0 6px;display:flex;align-items:center;gap:8px}
.pl-label .pl-step{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:var(--primary-color);color:#fff;font-size:11px}
.pl-section{margin-bottom:16px}.pl-section:last-child{margin-bottom:0}
.pl-select,.pl-input{width:100%;padding:7px 10px;border:1px solid var(--border-color);border-radius:5px;background:var(--control-bg);color:var(--text-color)}
.pl-cards{display:flex;flex-direction:column;gap:8px}
.pl-card{border:1px solid var(--border-color);border-radius:6px;padding:9px 10px;cursor:pointer;background:var(--control-bg)}
.pl-card.selected{border-color:var(--primary-color);box-shadow:0 0 0 1px var(--primary-color);background:var(--card-bg)}
.pl-card-title{font-weight:600;font-size:13px}
.pl-card-sub{font-size:11px;color:var(--text-muted)}
.pl-preview{background:var(--subtle-fg);border-radius:6px;display:flex;align-items:center;justify-content:center;min-height:150px;padding:14px;overflow:hidden}
.pl-preview-canvas{position:relative;background:#fff;color:#111;box-shadow:0 1px 4px rgba(0,0,0,.2)}
.pl-preview-note{font-size:11px;color:var(--text-muted);margin-top:6px}
.pl-filter-row{display:flex;gap:6px;align-items:center;margin-top:8px}
.pl-filter-row select{width:42%}.pl-filter-row input{flex:1;min-width:0}
.pl-doc-search{position:relative}
.pl-doc-results,.pl-item-results{position:absolute;left:0;right:0;top:100%;background:var(--card-bg);border:1px solid var(--border-color);border-radius:5px;max-height:260px;overflow:auto;z-index:50;box-shadow:0 4px 14px rgba(0,0,0,.15)}
.pl-doc-row{padding:7px 10px;cursor:pointer;font-size:13px}.pl-doc-row:hover{background:var(--control-bg)}
.pl-selected-doc{display:inline-flex;align-items:center;gap:8px;padding:6px 10px;background:var(--control-bg);border-radius:5px;margin-top:8px;max-width:100%}
.pl-items-toolbar{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.pl-items-toolbar input[type=text]{flex:1;min-width:160px}
.pl-items-toolbar select{width:auto}
.pl-item-groups{max-height:440px;overflow:auto;border:1px solid var(--border-color);border-radius:6px}
.pl-item-group{border-bottom:1px solid var(--border-color)}.pl-item-group:last-child{border-bottom:0}.pl-item-group.pl-hidden{display:none}
.pl-item-group-head{display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--subtle-fg)}
.pl-item-group-info{flex:1;min-width:0}
.pl-item-group-title{font-weight:600;font-size:13px}
.pl-item-group-sub{font-size:11px;color:var(--text-muted)}
.pl-item-group-serials{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px 10px 34px}
.pl-serial-chip{display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border:1px solid var(--border-color);border-radius:14px;font-size:11px;background:var(--card-bg);cursor:pointer;margin:0}
.pl-tag-printed{display:inline-block;padding:1px 6px;border-radius:10px;background:var(--green-100,#e3f6e8);color:var(--green-600,#1c8a3e);font-size:10px}
.pl-tag-status{display:inline-block;padding:1px 6px;border-radius:10px;background:var(--control-bg);font-size:10px}
.pl-row-error{color:var(--red-600,#c0392b);font-size:11px;margin-top:2px}
.pl-item-group.pl-row-incomplete{background:rgba(220,50,50,.05)}
.pl-item-group.pl-row-incomplete .pl-item-group-head{background:rgba(220,50,50,.07)}
.pl-mode-toggle{display:inline-flex;border:1px solid var(--border-color);border-radius:6px;overflow:hidden;margin-bottom:10px}
.pl-mode-toggle button{border:none;background:none;padding:5px 12px;font-size:12px;cursor:pointer;color:var(--text-muted)}
.pl-mode-toggle button.active{background:var(--control-bg);color:var(--text-color);font-weight:600}
.pl-empty{color:var(--text-muted);padding:18px 4px;text-align:center}
.pl-bar{position:sticky;bottom:0;z-index:20;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 16px;border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg);box-shadow:0 -2px 10px rgba(0,0,0,.06)}
.pl-bar-count{flex:1;min-width:160px}
.pl-bar-count b{font-size:14px}
.pl-bar-sub{font-size:11px;color:var(--text-muted)}
.pl-bar label{margin:0;font-size:12px;display:inline-flex;align-items:center;gap:5px}
.pl-bar .pl-reason{width:220px}
.pl-bar .pl-output{width:190px}
.pl-bar .pl-printer{width:300px;max-width:100%}
.pl-bar .pl-printer.pl-wrong{border-color:var(--red-500,#e24c4c);color:var(--red-600,#c0392b)}
.pl-progress{height:4px;border-radius:2px;background:var(--control-bg);overflow:hidden;margin-top:5px;display:none}
.pl-progress > div{height:100%;width:0;background:var(--primary-color);transition:width .2s}
</style>
<div class="pl-wrap">
  <div class="pl-top">
    <div class="pl-tabs">
      <button type="button" class="pl-tab-btn active" data-tab="doc">${__('Print by Document')}</button>
      <button type="button" class="pl-tab-btn" data-tab="serial">${__('Print by Serial Number')}</button>
    </div>
    <div class="pl-agent"><span class="pl-dot"></span><span class="pl-agent-text"></span></div>
  </div>

  <div class="pl-tab-body active" data-tab-body="doc">
    <div class="pl-cols">
      <div class="pl-col">
        <div class="pl-panel">
          <div class="pl-section">
            <div class="pl-label"><span class="pl-step">1</span>${__('Document type')}</div>
            <select class="pl-select pl-doctype-select"><option value="">${__('Select a document type...')}</option></select>
          </div>
          <div class="pl-section pl-disabled pl-needs-doctype">
            <div class="pl-label"><span class="pl-step">2</span>${__('Label')}</div>
            <div class="pl-cards pl-template-cards"><div class="pl-card-sub">${__('Choose a document type first.')}</div></div>
          </div>
          <div class="pl-section pl-disabled pl-needs-doctype">
            <div class="pl-label"><span class="pl-step">3</span>${__('Document')}</div>
            <div class="pl-doc-search">
              <input type="text" class="pl-input pl-doc-input" placeholder="${__('Search by name...')}">
              <div class="pl-doc-results" style="display:none"></div>
            </div>
            <div class="pl-selected-doc-slot"></div>
            <div class="pl-filter-rows"></div>
            <button type="button" class="btn btn-xs btn-default pl-add-filter" style="display:none;margin-top:8px">${__('Add Filter')}</button>
          </div>
        </div>
      </div>
      <div class="pl-col">
        <div class="pl-panel">
          <div class="pl-label">${__('Label preview')}</div>
          <div class="pl-preview pl-main-preview"><span class="pl-card-sub">${__('Choose a label to see it here.')}</span></div>
          <div class="pl-preview-note"><span class="pl-preview-scale"></span> ${__('Positions and sizes are to scale; letter shapes differ slightly from the printer\'s font.')}</div>
        </div>
        <div class="pl-panel pl-step-4"><div class="pl-empty">${__('Choose a label and a document to list what can be printed.')}</div></div>
      </div>
    </div>
  </div>

  <div class="pl-tab-body" data-tab-body="serial">
    <div class="pl-cols">
      <div class="pl-col">
        <div class="pl-panel">
          <div class="pl-label"><span class="pl-step">1</span>${__('Item')}</div>
          <div class="pl-doc-search pl-item-search-box">
            <input type="text" class="pl-input pl-serial-item-input" placeholder="${__('Search item code or name...')}">
            <div class="pl-item-results" style="display:none"></div>
          </div>
          <div class="pl-selected-item-wrap"></div>
          <div class="pl-preview-note pl-serial-note" style="margin-top:12px">${__('A serial printed before uses its original label. Others use the Active label template made for the Serial No document type.')}</div>
        </div>
        <div class="pl-panel">
          <div class="pl-label">${__('Label preview')}</div>
          <div class="pl-preview pl-serial-preview"><span class="pl-card-sub">${__('Shown once a serial with print history is found.')}</span></div>
        </div>
      </div>
      <div class="pl-col">
        <div class="pl-panel pl-disabled pl-step-serials">
          <div class="pl-label"><span class="pl-step">2</span>${__('Serial numbers')}</div>
          <div class="pl-items-toolbar">
            <input type="text" class="pl-input pl-serial-search" placeholder="${__('Search serial number...')}">
            <button type="button" class="btn btn-xs btn-default pl-serial-select-all">${__('Select All')}</button>
            <button type="button" class="btn btn-xs btn-default pl-serial-select-none">${__('Select None')}</button>
          </div>
          <div class="pl-item-groups pl-serial-list"></div>
        </div>
      </div>
    </div>
  </div>

  <div class="pl-bar">
    <div class="pl-bar-count"><b class="pl-bar-title"></b><div class="pl-bar-sub"></div><div class="pl-progress"><div></div></div></div>
    <select class="pl-select pl-printer" title="${__('Printer, with the label size loaded in it')}" style="display:none"></select>
    <select class="pl-select pl-output">
      <option value="zebra">${__('Label printer')}</option>
      <option value="pdf">${__('PDF (normal printer)')}</option>
    </select>
    <button type="button" class="btn btn-primary pl-print" disabled>${__('Print')}</button>
  </div>
</div>`);

    const $r = $root;
    const api = (method, args) => new Promise((resolve, reject) => frappe.call({ method, args: args || {}, callback: r => resolve(r.message), error: reject }));
    const esc = v => frappe.utils.escape_html(String(v == null ? '' : v));
    const is_empty = v => v === undefined || v === null || v === '';

    let state = { tab: 'doc', doctype: null, template: null, doc_name: null, doc_title: null, filters: [], filter_fields: [], busy: false };
    // What the Print button would print right now. Each tab / mode sets
    // its entry to a function returning {jobs:[{ids, options}], note} (or
    // null when nothing is printable yet); the action bar only ever
    // calls it -- it knows nothing about items, serials or copies.
    let plan = { doc: () => null, serial: () => null };
    let after_print = { doc: null, serial: null };

    // ---- Output + Zebra Browser Print status -----------------------------
    const output = () => $r.find('.pl-output').val() || 'zebra';
    // ---- Printer choice: every enabled printer with the label size loaded in it ----
    let printer_choice = { printers: [], default: null, label: {} };
    const chosen_printer = () => printer_choice.printers.find(p => p.name === $r.find('.pl-printer').val()) || null;
    async function load_printers() {
        const $s = $r.find('.pl-printer').empty();
        printer_choice = { printers: [], default: null, label: {} };
        if (!state.template) { $s.hide(); return; }
        try {
            printer_choice = await api('label_printing.governance.get_printer_options', { template: state.template.name, source_doctype: state.doc_name ? state.doctype : null, source_name: state.doc_name || null }) || printer_choice;
        } catch (e) { console.error(e); }
        printer_choice.printers.forEach(p => $s.append($('<option>').val(p.name).text(label_printing.printer_option_label(p))));
        if (printer_choice.default) $s.val(printer_choice.default);
        show_printer_choice();
    }
    function show_printer_choice() {
        const p = chosen_printer();
        $r.find('.pl-printer').toggle(output() === 'zebra' && state.tab === 'doc' && printer_choice.printers.length > 0).toggleClass('pl-wrong', !!p && p.matches === false);
    }
    $r.find('.pl-printer').on('change', () => { show_printer_choice(); check_agent(); });

    // Says where the chosen label will print. Zebra Browser Print is only
    // probed when the label's printer actually uses it -- a network printer
    // is printed by the server and needs nothing on this computer.
    const printer_cache = {};
    function get_printer(name) {
        if (!printer_cache[name]) printer_cache[name] = api('label_printing.api.get_printer', { printer: name }).catch(() => null);
        return printer_cache[name];
    }
    let agent_seq = 0;
    async function check_agent() {
        const seq = ++agent_seq;
        const $a = $r.find('.pl-agent').removeClass('ok bad');
        const $t = $a.find('.pl-agent-text').removeAttr('title');
        const set = (cls, text, title) => { if (seq !== agent_seq) return; $a.removeClass('ok bad').addClass(cls); $t.text(text); if (title) $t.attr('title', title); };
        if (output() !== 'zebra') return set('', __('Output: PDF for a normal printer.'));
        const printer = state.tab === 'doc' ? chosen_printer() : null;
        if (!printer) return set('', state.tab === 'doc' ? __('Choose a label to see where it prints.') : __('Each serial prints on a printer loaded with its label size.'));
        const shown = printer.printer_name || printer.name;
        if (printer.matches === false) {
            return set('bad', __('{0} has {1} labels loaded; this label is {2} x {3} mm. Choose another printer.', [shown, printer.loaded, printer_choice.label.width, printer_choice.label.height]));
        }
        if (printer && printer.connection_type === label_printing.SERVER_CONNECTION) {
            return set('ok', __('Printer: {0} (network, {1}:{2}) - printed by the server', [shown, printer.ip_address || '?', cint(printer.port) || 9100]));
        }
        set('', __('Checking Zebra Browser Print for {0}...', [shown]));
        try {
            const device = await label_printing.browser_print.resolve_device(printer || {});
            set('ok', __('Printer: {0} - connected through Zebra Browser Print', [device.name || shown]));
        } catch (e) {
            set('bad', __('Printer {0} is not reachable from this computer. Click for help, or choose PDF.', [shown]), e.message);
        }
    }
    $r.find('.pl-agent').css('cursor', 'pointer').on('click', function () {
        const detail = $(this).find('.pl-agent-text').attr('title');
        if (!$(this).hasClass('bad') || !detail) return;
        frappe.msgprint({ title: __('Printer not reachable'), indicator: 'red', message: `<p>${esc(detail)}</p>
            <p>${__('Zebra Browser Print is a small program from Zebra that must be installed and running on this computer, with the printer added in it. If your printer is on the network, you can instead set its Connection Type to "Network - Direct from Server" in Manage Printer, and nothing is needed on this computer.')}</p>` });
    });
    $r.find('.pl-output').on('change', () => { show_printer_choice(); check_agent(); refresh_bar(); });

    // ---- Action bar -------------------------------------------------------
    function current_plan() {
        try { return plan[state.tab]() || null; } catch (e) { console.error(e); return null; }
    }
    function refresh_bar() {
        if (state.busy) return;
        const p = current_plan();
        const count = p ? p.jobs.reduce((n, j) => n + j.ids.length, 0) : 0;
        const serial_tab = state.tab === 'serial';
        $r.find('.pl-bar-title').text(count ? __('{0} label(s) ready to print', [count]) : __('Nothing selected'));
        $r.find('.pl-bar-sub').text((p && p.note) || (count ? '' : (serial_tab ? __('Select an item, then tick the serial numbers to print.') : __('Choose a label and a document, then select what to print.'))));
        $r.find('.pl-print').prop('disabled', !count).text(count ? (output() === 'pdf' ? __('Create PDF ({0})', [count]) : __('Print {0} label(s)', [count])) : __('Print'));
    }

    async function run_print(ids, options) {
        const fn = output() === 'pdf' ? label_printing.print_job_pdf : label_printing.print_job;
        try {
            return (await fn(null, ids, options)) || {};
        } catch (e) {
            console.error(e);
            const message = (e && e.message) || '';
            if (message) frappe.msgprint({ title: __('Printing failed'), indicator: 'red', message: esc(message) });
            return { error: message || 'error' };
        }
    }

    // The one place anything on this page prints from.
    async function print_plan(p) {
        if (state.busy || !p || !p.jobs.length) return;
        if (output() === 'zebra' && state.tab === 'doc') {
            const answer = await label_printing.confirm_printer_size(chosen_printer(), printer_choice.label);
            if (answer === 'cancel') return;
            if (answer === 'updated') { const keep = $r.find('.pl-printer').val(); await load_printers(); $r.find('.pl-printer').val(keep); show_printer_choice(); check_agent(); }
        }
        const total = p.jobs.reduce((n, j) => n + j.ids.length, 0);
        let done = 0, res = {};
        const $fill = $r.find('.pl-progress').show().find('div').css('width', '0');
        const show = () => {
            $r.find('.pl-bar-title').text(__('Printing {0} of {1}...', [Math.min(done + 1, total), total]));
            $fill.css('width', Math.round(done / total * 100) + '%');
        };
        const tab = state.tab;
        state.busy = true;
        $r.find('.pl-print').prop('disabled', true);
        $r.find('.pl-bar-sub').text('');
        show();
        for (const job of p.jobs) {
            res = await run_print(job.ids, Object.assign({}, job.options, { on_progress: () => { done++; show(); } }));
            if (res.error) break; // don't keep creating jobs against a printer that isn't working
        }
        state.busy = false;
        $r.find('.pl-progress').hide();
        if (after_print[tab]) await after_print[tab](res);
        refresh_bar();
        $r.find('.pl-bar-sub').text(res.error
            ? __('Stopped: {0} of {1} printed. Fix the problem and press Print again to continue.', [done, total])
            : (done ? __('{0} label(s) printed.', [done]) : __('Nothing was printed.')));
    }
    $r.find('.pl-print').on('click', () => print_plan(current_plan()));

    // ---- Tabs -------------------------------------------------------------
    $r.find('.pl-tab-btn').on('click', function () {
        state.tab = $(this).attr('data-tab');
        $r.find('.pl-tab-btn').removeClass('active'); $(this).addClass('active');
        $r.find('.pl-tab-body').removeClass('active');
        $r.find(`.pl-tab-body[data-tab-body="${state.tab}"]`).addClass('active');
        show_printer_choice();
        refresh_bar();
        check_agent();
    });

    // ---- Label preview ----------------------------------------------------
    const template_cache = {};
    function get_template(name) {
        if (!template_cache[name]) template_cache[name] = api('frappe.client.get', { doctype: 'Label Template', name });
        return template_cache[name];
    }
    // Real preview: values are resolved on the server from the chosen
    // document (same engine as the printed output) and drawn, barcodes
    // included, by the shared renderer in label_render.js.
    let preview_seq = 0;
    async function render_preview($container, template_name, source, max_px) {
        const seq = ++preview_seq;
        const layout = await label_printing.fetch_layout(template_name, source || {});
        if (seq !== preview_seq && $container.hasClass('pl-main-preview')) return;
        // Aim for actual size (small labels up to 2x so they stay readable),
        // shrinking only when the label would not fit the panel.
        const w = flt(layout.width) || 50, h = flt(layout.height) || 30, actual = label_printing.PX_PER_MM;
        const avail = Math.max(220, (max_px || $container.width() || 420) - 30);
        const px_per_mm = Math.max(1, Math.min(Math.max(actual, Math.min(actual * 2, 380 / w)), avail / w, 640 / h));
        const drawn = label_printing.draw_label($container, layout, { px_per_mm });
        $container.closest('.pl-panel').find('.pl-preview-scale').text(__('{0} x {1} mm, shown at {2}% of actual size.', [flt(layout.width), flt(layout.height), drawn.percent]));
    }
    // source: {row_idx, serial_no} within the chosen document (optional)
    function show_main_preview(source) {
        const $p = $r.find('.pl-main-preview');
        if (!state.template) return $p.html(`<span class="pl-card-sub">${__('Choose a label to see it here.')}</span>`);
        const src = state.doc_name ? Object.assign({ doctype: state.doctype, name: state.doc_name }, source || {}) : {};
        return render_preview($p, state.template.name, src).catch(e => console.error(e));
    }

    // ---- Step 1: document type ---------------------------------------------
    function clear_step4() {
        plan.doc = () => null; after_print.doc = null;
        $r.find('.pl-step-4').html(`<div class="pl-empty">${__('Choose a label and a document to list what can be printed.')}</div>`);
        refresh_bar();
    }
    function reset_after_doctype() {
        state.template = null; state.doc_name = null; state.doc_title = null; state.filters = []; state.filter_fields = [];
        $r.find('.pl-template-cards').empty();
        $r.find('.pl-selected-doc-slot').empty();
        $r.find('.pl-doc-input').val('');
        $r.find('.pl-filter-rows').empty();
        $r.find('.pl-add-filter').hide();
        $r.find('.pl-needs-doctype').toggleClass('pl-disabled', !state.doctype);
        load_printers();
        show_main_preview();
        clear_step4();
    }
    async function load_doctypes() {
        const doctypes = await api('label_printing.api.get_printable_doctypes') || [];
        const $select = $r.find('.pl-doctype-select');
        doctypes.forEach(dt => $select.append($('<option>').val(dt).text(__(dt))));
        if (!doctypes.length) {
            $r.find('.pl-step-4').html(`<div class="pl-empty">${__('No Active Label Template exists yet.')} <a class="pl-new-template">${__('Create a label template')}</a></div>`);
            $r.find('.pl-new-template').on('click', () => frappe.new_doc('Label Template'));
        }
    }
    $r.find('.pl-doctype-select').on('change', function () {
        state.doctype = $(this).val() || null;
        reset_after_doctype();
        if (state.doctype) load_templates();
    });

    // ---- Step 2: label (template) ------------------------------------------
    let templates = [];
    async function load_templates() {
        templates = await api('label_printing.api.get_print_buttons', { doctype: state.doctype }) || [];
        const $cards = $r.find('.pl-template-cards').empty();
        if (!templates.length) {
            $cards.append(`<div class="pl-card-sub">${__('No Active Label Template exists yet for {0}.', [esc(state.doctype)])}</div>`);
            return;
        }
        templates.forEach(t => {
            const card = $(`<div class="pl-card" data-name="${esc(t.name)}">
                <div class="pl-card-title">${esc(t.print_button_label || t.name)}</div>
                <div class="pl-card-sub">${t.source_child_table ? __('One per item / serial number') : __('One per document')}<span class="pl-card-size"></span>${(t.page_format && t.page_format !== 'Roll') ? ' · ' + esc(__(t.page_format)) : (cint(t.number_of_ups) > 1 ? ' · ' + __('{0} across', [cint(t.number_of_ups)]) : '')}</div>
            </div>`);
            get_template(t.name).then(tpl => card.find('.pl-card-size').text(` · ${flt(tpl.label_width_mm)} × ${flt(tpl.label_height_mm)} mm`), () => {});
            card.on('click', () => select_template(t));
            $cards.append(card);
        });
        if (templates.length === 1) await select_template(templates[0]);
    }
    async function select_template(t) {
        $r.find('.pl-template-cards .pl-card').removeClass('selected').filter(function () { return $(this).attr('data-name') === t.name; }).addClass('selected');
        state.template = t;
        state.filters = [];
        // Sheet layouts only print as PDF; switch the output for the operator.
        const sheet = t.page_format && t.page_format !== 'Roll';
        if (sheet && output() !== 'pdf') $r.find('.pl-output').val('pdf');
        $r.find('.pl-output option[value="zebra"]').prop('disabled', !!sheet);
        await load_printers();
        check_agent();
        show_main_preview();
        await load_filter_fields();
        await maybe_show_step4();
    }

    // ---- Filters (scoped to fields the chosen template actually uses) ------
    async function load_filter_fields() {
        state.filter_fields = await api('label_printing.api.get_template_filter_fields', { template: state.template.name }) || [];
        $r.find('.pl-add-filter').toggle(!!state.filter_fields.length);
        render_filter_rows();
    }
    function render_filter_rows() {
        const $rows = $r.find('.pl-filter-rows').empty();
        if (!state.filter_fields.length) return;
        state.filters.forEach((f, idx) => {
            const $row = $(`<div class="pl-filter-row" data-idx="${idx}">
                <select class="pl-select pl-filter-field"><option value="">${__('Field...')}</option>${state.filter_fields.map(fld => `<option value="${esc(fld.value)}" data-scope="${fld.scope}" data-child="${esc(fld.child_doctype || '')}" ${fld.value === f[0] ? 'selected' : ''}>${esc(fld.label)}${fld.scope === 'child' ? ' (' + __('item') + ')' : ''}</option>`).join('')}</select>
                <input type="text" class="pl-input pl-filter-value" placeholder="${__('contains...')}" value="${esc(f[1] || '')}">
                <button type="button" class="btn btn-xs btn-default pl-remove-filter" aria-label="${__('Remove filter')}">×</button>
            </div>`);
            $row.find('.pl-remove-filter').on('click', () => { state.filters.splice(idx, 1); render_filter_rows(); run_doc_search(); });
            $rows.append($row);
        });
    }
    $r.find('.pl-add-filter').on('click', () => { collect_filters(); state.filters.push(['', '', 'parent', null]); render_filter_rows(); });
    function collect_filters() {
        // .map() flattens returned arrays, so each row is wrapped once more.
        state.filters = $r.find('.pl-filter-row').map(function () {
            const $opt = $(this).find('.pl-filter-field option:selected');
            return [[$opt.val(), $(this).find('.pl-filter-value').val(), $opt.attr('data-scope') || 'parent', $opt.attr('data-child') || null]];
        }).get();
    }
    const active_filters = () => state.filters.filter(f => f[0] && f[1]);
    $r.on('change', '.pl-filter-field', () => { collect_filters(); run_doc_search(); });
    $r.on('input', '.pl-filter-value', frappe.utils.debounce(() => { collect_filters(); run_doc_search(); }, 400));

    // ---- Step 3: document ----------------------------------------------------
    let doc_search_timer = null;
    async function run_doc_search() {
        if (!state.doctype) return;
        const txt = $r.find('.pl-doc-input').val();
        const results = await api('label_printing.api.search_documents', { doctype: state.doctype, txt, filters: active_filters() }) || [];
        const $box = $r.find('.pl-doc-results').empty().show();
        if (!results.length) { $box.append(`<div class="pl-doc-row text-muted">${__('No matches')}</div>`); return; }
        results.forEach(row => {
            const label = row.title && row.title !== row.name ? `${esc(row.name)} — ${esc(row.title)}` : esc(row.name);
            $(`<div class="pl-doc-row">${label}</div>`).on('click', () => select_document(row.name, row.title)).appendTo($box);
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
        $r.find('.pl-selected-doc-slot').html(`<span class="pl-selected-doc"><a href="${frappe.utils.get_form_link(state.doctype, name)}" target="_blank">${esc(name)}</a>${title && title !== name ? ' — ' + esc(title) : ''} <a href="#" class="pl-change-doc">${__('change')}</a></span>`);
        $r.find('.pl-change-doc').on('click', (e) => {
            e.preventDefault(); state.doc_name = null; state.doc_title = null;
            $r.find('.pl-selected-doc-slot').empty(); show_main_preview(); clear_step4();
        });
        // printer rules can depend on the document (its warehouse), so choose again
        await load_printers();
        check_agent();
        await maybe_show_step4();
    }

    // ---- Step 4: what to print (shown once BOTH label + document are chosen) --
    async function maybe_show_step4() {
        if (!state.template || !state.doc_name) return clear_step4();
        await load_step4();
    }
    async function load_step4() {
        const $panel = $r.find('.pl-step-4').empty();
        plan.doc = () => null; after_print.doc = null;
        try {
            const printed = await api('label_printing.api.get_reprint_candidates', { source_doctype: state.doctype, source_name: state.doc_name });
            const printed_set = new Set(printed || []);
            if (state.template.source_child_table) await render_item_table($panel, printed_set);
            else await render_document_level($panel, printed_set);
        } catch (e) {
            console.error(e);
            $panel.html(`<div class="pl-row-error" style="white-space:pre-wrap">${__('Could not load this document.')}\n\n${esc(e && (e.message || e.responseText) || e)}</div>`);
        }
        refresh_bar();
    }
    const job_options = (row) => ({
        source_doctype: state.doctype, source_name: state.doc_name, row: row || null,
        child_table: row ? state.template.source_child_table : null,
        template: state.template.name, printer: (chosen_printer() || {}).name || null,
    });

    async function render_item_table($panel, printed_set) {
        // Rows, label identities and default quantities come from the
        // template's Label Quantity rule, worked out on the server
        // (planning.py) -- the same plan batch printing and auto-print use.
        const print_plan = await api('label_printing.planning.get_print_plan', { template: state.template.name, source_doctype: state.doctype, source_name: state.doc_name });
        const groups = (print_plan.groups || []).map(g => Object.assign({ row: { idx: g.row_idx } }, g));
        const unresolved = print_plan.unresolved || [];
        if (unresolved.length) {
            $panel.append(`<div class="pl-row-error" style="margin-bottom:8px">${__('Could not read serial numbers for: {0}. Check that the Serial and Batch Bundle on those rows actually contains serial entries.', [esc(unresolved.join(', '))])}</div>`);
        }
        if (!groups.length) { $panel.append(`<div class="pl-empty">${__('No serial numbers / rows found on this document.')}</div>`); return; }
        // Rows without serial numbers print a quantity the operator can
        // edit; their identities are generated from that quantity.
        const group_ids = (group, $scope) => {
            if (!group.by_quantity) return group.ids;
            const $q = $scope ? $scope.find(`.pl-qty[data-gidx="${groups.indexOf(group)}"]`) : $();
            return label_printing.make_ids(group.base, $q.length ? Math.max(0, cint($q.val())) : group.ids.length);
        };

        // Preview shows the row's own values over the document's; on a
        // per-serial label serial_no is that one serial (as it prints).
        const preview_values = (group, id) => ({ row_idx: group.row.idx, serial_no: id || group.ids[0], label_no: 1, label_count: group.ids.length });
        show_main_preview(preview_values(groups[0]));

        const incomplete_count = groups.filter(g => g.missing.length).length;
        if (incomplete_count) {
            $panel.append(`<div class="pl-row-error" style="margin-bottom:8px">${__('{0} of {1} rows are missing values for fields used in this label. They are shown in red and left unselected.', [incomplete_count, groups.length])}</div>`);
        }

        $panel.append(`
            <div class="pl-mode-toggle">
                <button type="button" class="pl-mode-all active">${__('All items')}</button>
                <button type="button" class="pl-mode-one">${__('One row at a time')}</button>
            </div>
            <div class="pl-mode-body-all"></div>
            <div class="pl-mode-body-one" style="display:none"></div>
        `);
        let mode = 'all';
        const set_mode = m => {
            mode = m;
            $panel.find('.pl-mode-all').toggleClass('active', m === 'all'); $panel.find('.pl-mode-one').toggleClass('active', m === 'one');
            $panel.find('.pl-mode-body-all').toggle(m === 'all'); $panel.find('.pl-mode-body-one').toggle(m === 'one');
            refresh_bar();
        };
        $panel.find('.pl-mode-all').on('click', () => set_mode('all'));
        $panel.find('.pl-mode-one').on('click', () => set_mode('one'));

        // ---- Mode: all items (bulk, grouped) -----------------------------
        const $all = $panel.find('.pl-mode-body-all');
        $all.append(`
            <div class="pl-items-toolbar">
                <input type="text" class="pl-input pl-item-search" placeholder="${__('Filter by item, warehouse or serial number...')}">
                <select class="pl-select pl-row-filter">
                    <option value="all">${__('All rows')}</option>
                    <option value="unprinted">${__('Not yet printed')}</option>
                    <option value="complete">${__('Rows with all values')}</option>
                    <option value="incomplete">${__('Rows missing values')}</option>
                </select>
                <button type="button" class="btn btn-xs btn-default pl-select-all">${__('Select All')}</button>
                <button type="button" class="btn btn-xs btn-default pl-select-none">${__('Select None')}</button>
            </div>
            <div class="pl-item-groups"></div>
        `);
        const $groups = $all.find('.pl-item-groups');
        groups.forEach((group, gidx) => {
            const printed_count = group.ids.filter(id => printed_set.has(id)).length;
            const all_printed = printed_count === group.ids.length;
            const has_missing = group.missing.length > 0;
            const $group = $(`<div class="pl-item-group${has_missing ? ' pl-row-incomplete' : ''}" data-gidx="${gidx}" data-complete="${has_missing ? '0' : '1'}" data-printed="${all_printed ? '1' : '0'}" data-search="${esc((group.item_code + ' ' + group.item_name + ' ' + group.warehouse + ' ' + group.ids.join(' ')).toLowerCase())}">
                <div class="pl-item-group-head">
                    <label style="margin:0"><input type="checkbox" class="pl-group-check"></label>
                    <div class="pl-item-group-info">
                        <div class="pl-item-group-title">${esc(group.item_code)}${group.item_name && group.item_name !== group.item_code ? ' — ' + esc(group.item_name) : ''}</div>
                        <div class="pl-item-group-sub">${group.warehouse ? esc(group.warehouse) + ' · ' : ''}${group.qty !== '' ? __('Qty') + ' ' + esc(group.qty) + (group.uom ? ' ' + esc(group.uom) : '') + ' · ' : ''}${__('{0} label(s)', [group.ids.length])}${printed_count ? ' · ' + __('{0} already printed', [printed_count]) : ''}</div>
                        ${has_missing ? `<div class="pl-row-error">${__('Missing values for: {0}', [esc(group.missing.join(', '))])}</div>` : ''}
                    </div>
                    <button type="button" class="btn btn-xs btn-default pl-group-preview">${__('Preview')}</button>
                </div>
                <div class="pl-item-group-serials"></div>
            </div>`);
            const $serials = $group.find('.pl-item-group-serials');
            if (group.by_quantity) {
                // No serial numbers: one tick for the row + an editable number of labels.
                const checked = !has_missing && !all_printed;
                $serials.append(`<label class="pl-serial-chip"><input type="checkbox" class="pl-serial-check pl-qty-check" data-gidx="${gidx}"${checked ? ' checked' : ''}> ${__('Labels')}</label>
                    <input type="number" class="pl-input pl-qty" data-gidx="${gidx}" min="0" max="1000" value="${group.ids.length}" style="width:90px;padding:3px 8px">
                    ${printed_count ? `<span class="pl-tag-printed">${__('printed')}</span>` : ''}`);
            } else {
                group.ids.forEach((id, sidx) => {
                    // Default selection: everything not printed yet on rows with complete values.
                    const checked = !has_missing && !printed_set.has(id);
                    $serials.append(`<label class="pl-serial-chip"><input type="checkbox" class="pl-serial-check" data-gidx="${gidx}" data-sidx="${sidx}"${checked ? ' checked' : ''}> ${esc(id)} ${printed_set.has(id) ? `<span class="pl-tag-printed">${__('printed')}</span>` : ''}</label>`);
                });
            }
            $group.find('.pl-group-preview').on('click', () => show_main_preview(preview_values(group)));
            $group.find('.pl-group-check').on('change', function () { $group.find('.pl-serial-check').prop('checked', $(this).is(':checked')); sync_checks(); });
            $groups.append($group);
        });
        const all_checkboxes = () => $all.find('.pl-serial-check');
        function sync_checks() {
            $groups.find('.pl-item-group').each(function () {
                const $g = $(this), n = $g.find('.pl-serial-check').length, c = $g.find('.pl-serial-check:checked').length;
                $g.find('.pl-group-check').prop('checked', c === n).prop('indeterminate', c > 0 && c < n);
            });
            refresh_bar();
        }
        $all.on('change', '.pl-serial-check', sync_checks);
        $all.on('input change', '.pl-qty', refresh_bar);

        function apply_row_filter() {
            const q = $all.find('.pl-item-search').val().toLowerCase().trim();
            const m = $all.find('.pl-row-filter').val();
            $groups.find('.pl-item-group').each(function () {
                const $g = $(this);
                let hide = !!q && $g.attr('data-search').indexOf(q) === -1;
                if (!hide && m === 'complete') hide = $g.attr('data-complete') !== '1';
                if (!hide && m === 'incomplete') hide = $g.attr('data-complete') !== '0';
                if (!hide && m === 'unprinted') hide = $g.attr('data-printed') === '1';
                $g.toggleClass('pl-hidden', hide);
            });
        }
        $all.find('.pl-select-all').on('click', () => { $groups.find('.pl-item-group:not(.pl-hidden) .pl-serial-check').prop('checked', true); sync_checks(); });
        $all.find('.pl-select-none').on('click', () => { all_checkboxes().prop('checked', false); sync_checks(); });
        $all.find('.pl-item-search').on('input', apply_row_filter);
        $all.find('.pl-row-filter').on('change', apply_row_filter);

        // ---- Mode: one row at a time ---------------------------------------
        // Pick a row, see every mapped field with its actual value, set
        // copies, print -- then pick the next row and repeat.
        const $one = $panel.find('.pl-mode-body-one');
        $one.append(`
            <select class="pl-select pl-row-select" style="max-width:460px"><option value="">${__('Choose a row / item...')}</option></select>
            <div class="pl-row-detail"></div>
        `);
        const $rowSelect = $one.find('.pl-row-select');
        groups.forEach((group, gidx) => {
            $rowSelect.append($('<option>').val(gidx).text(`${group.item_code}${group.item_name && group.item_name !== group.item_code ? ' — ' + group.item_name : ''} (${group.ids.length})${group.missing.length ? '  ⚠ ' + __('missing values') : ''}`));
        });
        $one.on('change input', '.pl-one-serial-check, .pl-one-copies', refresh_bar);
        $rowSelect.on('change', function () {
            const gidx = $(this).val();
            const $detail = $one.find('.pl-row-detail').empty();
            if (gidx === '') return refresh_bar();
            const group = groups[gidx];
            show_main_preview(preview_values(group));
            if (group.missing.length) {
                $detail.append(`<div class="pl-row-error" style="margin-top:10px">${__('This row is missing values for: {0}. Those areas will print blank.', [esc(group.missing.join(', '))])}</div>`);
            }
            $detail.append(`<div class="pl-label" style="margin-top:12px">${__('Values on this label')}</div><div class="pl-item-groups pl-one-values" style="max-height:200px"></div>`);
            const $vals = $detail.find('.pl-one-values');
            (group.values || []).forEach(f => {
                const value = f.value, empty = f.empty;
                $vals.append(`<div class="pl-item-group${empty ? ' pl-row-incomplete' : ''}"><div class="pl-item-group-head" style="background:none;padding:5px 10px"><div class="pl-item-group-sub" style="width:40%">${esc(f.label)}</div><div class="${empty ? 'pl-row-error' : ''}" style="flex:1;font-size:12px">${empty ? __('(no value)') : esc(value)}</div></div></div>`);
            });
            $detail.append(`<div class="pl-label" style="margin-top:12px">${group.by_quantity ? __('Labels for this row') : __('Serial numbers')}</div><div class="pl-item-group-serials" style="padding-left:0"></div>`);
            const $serials2 = $detail.find('.pl-item-group-serials');
            group.ids.forEach((id, sidx) => {
                $serials2.append(`<label class="pl-serial-chip"><input type="checkbox" class="pl-one-serial-check" data-sidx="${sidx}" checked> ${esc(id)} ${printed_set.has(id) ? `<span class="pl-tag-printed">${__('printed')}</span>` : ''}</label>`);
            });
            $detail.append(`<div class="pl-label" style="margin-top:12px">${__('Copies of each label')}</div><input type="number" class="pl-input pl-one-copies" value="1" min="1" style="max-width:120px">`);
            refresh_bar();
        });

        plan.doc = () => {
            if (mode === 'all') {
                const by_group = {};
                all_checkboxes().filter(':checked').each(function () {
                    const g = $(this).attr('data-gidx');
                    if ($(this).hasClass('pl-qty-check')) by_group[g] = group_ids(groups[g], $all);
                    else (by_group[g] = by_group[g] || []).push(groups[g].ids[$(this).attr('data-sidx')]);
                });
                const jobs = Object.keys(by_group).filter(g => by_group[g].length).map(g => ({ ids: by_group[g], options: job_options(groups[g].row) }));
                return jobs.length ? { jobs } : null;
            }
            const gidx = $rowSelect.val();
            if (gidx === '') return null;
            const group = groups[gidx];
            const ids = $one.find('.pl-one-serial-check:checked').map(function () { return group.ids[$(this).attr('data-sidx')]; }).get();
            if (!ids.length) return null;
            const copies = Math.min(500, Math.max(1, cint($one.find('.pl-one-copies').val()) || 1));
            return {
                jobs: Array.from({ length: copies }, () => ({ ids, options: job_options(group.row) })),
                note: copies > 1 ? __('{0} copies of {1} label(s)', [copies, ids.length]) : '',
            };
        };
        // After a bulk print, reload so "printed" tags and the default
        // selection are current. In one-row mode stay put, so the operator
        // can pick the next row straight away.
        after_print.doc = async () => { if (mode === 'all') await load_step4(); };
        sync_checks();
    }

    async function render_document_level($panel, printed_set) {
        show_main_preview({ serial_no: state.doc_name });
        const print_plan = await api('label_printing.planning.get_print_plan', { template: state.template.name, source_doctype: state.doctype, source_name: state.doc_name });
        const default_copies = Math.max(1, cint(print_plan.default_copies) || 1);
        const missing = print_plan.missing || [];
        const already = printed_set.size;
        $panel.append(`
            ${missing.length ? `<div class="pl-row-error" style="margin-bottom:10px">${__('This document has no value for: {0}. Those areas will print blank.', [esc(missing.join(', '))])}</div>` : ''}
            <div class="pl-label">${__('Number of labels')}</div>
            <input type="number" class="pl-input pl-copies" value="${default_copies}" min="1" style="max-width:140px">
            <div class="pl-preview-note">${__('One label per carton or pallet. With more than one, labels are numbered {0}-1, {0}-2, ...', [esc(state.doc_name)])}</div>
            ${already ? `<div class="pl-preview-note">${__('{0} label(s) were already printed for this document. Printing again is allowed.', [already])}</div>` : ''}
        `);
        $panel.find('.pl-copies').on('input change', () => {
            refresh_bar();
            const n = Math.max(1, cint($panel.find('.pl-copies').val()) || 1);
            show_main_preview({ serial_no: n === 1 ? state.doc_name : `${state.doc_name}-1`, label_no: 1, label_count: n });
        });
        plan.doc = () => {
            const n = Math.min(500, Math.max(1, cint($panel.find('.pl-copies').val()) || 1));
            return { jobs: [{ ids: label_printing.make_ids(state.doc_name, n), options: job_options(null) }] };
        };
        after_print.doc = async (res) => { if (!res.error) await load_step4(); };
    }

    // ---- Tab 2: reprint by serial number (item first) -----------------------
    let item_search_timer = null;
    let serial_state = { item_code: null, serials: [] };
    $r.find('.pl-serial-item-input').on('input', function () { clearTimeout(item_search_timer); item_search_timer = setTimeout(run_item_search, 250); });
    $r.find('.pl-serial-item-input').on('focus', run_item_search);
    async function run_item_search() {
        const txt = $r.find('.pl-serial-item-input').val();
        const results = await api('label_printing.api.search_items', { txt }) || [];
        const $box = $r.find('.pl-item-results').empty().show();
        if (!results.length) { $box.append(`<div class="pl-doc-row text-muted">${__('No matching serialized items')}</div>`); return; }
        results.forEach(row => {
            $(`<div class="pl-doc-row">${esc(row.item_code)}${row.item_name && row.item_name !== row.item_code ? ' — ' + esc(row.item_name) : ''}</div>`)
                .on('click', () => select_serial_item(row.item_code)).appendTo($box);
        });
    }
    async function select_serial_item(item_code) {
        serial_state.item_code = item_code;
        $r.find('.pl-item-results').hide();
        $r.find('.pl-serial-item-input').val('');
        $r.find('.pl-selected-item-wrap').html(`<span class="pl-selected-doc">${esc(item_code)} <a href="#" class="pl-change-item">${__('change')}</a></span>`);
        $r.find('.pl-change-item').on('click', (e) => {
            e.preventDefault(); serial_state.item_code = null; serial_state.serials = [];
            $r.find('.pl-selected-item-wrap').empty(); $r.find('.pl-serial-list').empty(); $r.find('.pl-step-serials').addClass('pl-disabled'); refresh_bar();
        });
        $r.find('.pl-step-serials').removeClass('pl-disabled');
        await load_serials_for_item();
    }
    // Where a serial's label comes from: the label it was printed with
    // before, otherwise an Active template made for the Serial No DocType.
    let serial_template = undefined;
    const find_source = async s => {
        if (s._source === undefined) {
            try { s._source = await api('label_printing.print_api.find_reprint_source', { serial_no: s.name }) || null; } catch (e) { s._source = null; }
            if (!s._source) {
                if (serial_template === undefined) {
                    try { serial_template = ((await api('label_printing.api.get_print_buttons', { doctype: 'Serial No' })) || []).find(t => !t.source_child_table) || null; } catch (e) { serial_template = null; }
                }
                if (serial_template) s._source = { source_doctype: 'Serial No', source_name: s.name, template: serial_template.name, printer: serial_template.printer, fresh: true };
            }
        }
        return s._source;
    };
    async function load_serials_for_item() {
        const serials = await api('label_printing.api.get_serials_for_item', { item_code: serial_state.item_code });
        serial_state.serials = serials || [];
        const $list = $r.find('.pl-serial-list').empty();
        refresh_bar();
        if (!serial_state.serials.length) { $list.append(`<div class="pl-empty">${__('No serial numbers found for this item.')}</div>`); return; }
        let preview_shown = false;
        for (let idx = 0; idx < serial_state.serials.length; idx++) {
            const s = serial_state.serials[idx];
            const source = await find_source(s);
            if (source && !preview_shown) {
                preview_shown = true;
                render_preview($r.find('.pl-serial-preview'), source.template, { doctype: source.source_doctype, name: source.source_name, serial_no: s.name }, 280).catch(e => console.error(e));
            }
            $list.append(`<div class="pl-item-group" data-idx="${idx}" data-search="${esc(s.name.toLowerCase())}">
                <div class="pl-item-group-head">
                    <label style="margin:0"><input type="checkbox" class="pl-serial-item-check" data-idx="${idx}" ${source ? '' : 'disabled'}></label>
                    <div class="pl-item-group-info">
                        <div class="pl-item-group-title">${esc(s.name)}</div>
                        <div class="pl-item-group-sub">${s.warehouse ? esc(s.warehouse) + ' · ' : ''}<span class="pl-tag-status">${esc(s.status || '')}</span> · ${source ? esc(source.template) + (source.fresh ? '' : ' · ' + esc(source.source_doctype) + ' ' + esc(source.source_name) + ' · ' + __('printed before')) : __('no label template for Serial No yet')}</div>
                    </div>
                </div>
            </div>`);
        }
    }
    const all_serial_checks = () => $r.find('.pl-serial-item-check:not(:disabled)');
    $r.on('change', '.pl-serial-item-check', refresh_bar);
    $r.find('.pl-serial-select-all').on('click', () => { $r.find('.pl-serial-list .pl-item-group:not(.pl-hidden) .pl-serial-item-check:not(:disabled)').prop('checked', true); refresh_bar(); });
    $r.find('.pl-serial-select-none').on('click', () => { all_serial_checks().prop('checked', false); refresh_bar(); });
    $r.find('.pl-serial-search').on('input', function () {
        const q = $(this).val().toLowerCase().trim();
        $r.find('.pl-serial-list .pl-item-group').each(function () { $(this).toggleClass('pl-hidden', !!q && $(this).attr('data-search').indexOf(q) === -1); });
    });
    plan.serial = () => {
        // .map() flattens returned arrays: a serial without history contributes nothing.
        const jobs = all_serial_checks().filter(':checked').map(function () {
            const s = serial_state.serials[$(this).attr('data-idx')];
            const src = s && s._source;
            return src ? [{ ids: [s.name], options: { source_doctype: src.source_doctype, source_name: src.source_name, template: src.template, printer: null } }] : [];
        }).get();
        return jobs.length ? { jobs } : null;
    };

    // Opened from a document's Labels button (see label_printing.js):
    // jump straight to that document type + label + document.
    wrapper.pl_preselect = async function (opts) {
        if (!opts || !opts.doctype) return;
        await doctypes_loaded;
        const $select = $r.find('.pl-doctype-select');
        if (!$select.find('option').filter(function () { return this.value === opts.doctype; }).length) return;
        $r.find('.pl-tab-btn[data-tab="doc"]').trigger('click');
        $select.val(opts.doctype);
        state.doctype = opts.doctype;
        reset_after_doctype();
        await load_templates();
        if (opts.template && !(state.template && state.template.name === opts.template)) {
            const t = templates.find(x => x.name === opts.template);
            if (t) await select_template(t);
        }
        if (opts.doc_name) await select_document(opts.doc_name, null);
    };
    wrapper.pl_check_agent = check_agent;

    const doctypes_loaded = load_doctypes();
    refresh_bar();
    check_agent();
};

frappe.pages['print-label'].on_page_show = function (wrapper) {
    const opts = frappe.route_options;
    if (opts && opts.doctype && wrapper.pl_preselect) {
        frappe.route_options = null;
        wrapper.pl_preselect(opts);
    }
    if (wrapper.pl_check_agent) wrapper.pl_check_agent();
};
