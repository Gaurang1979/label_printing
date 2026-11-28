frappe.provide("label_printing"); // each file may load first; never assume another one created the namespace
frappe.ui.form.on('Label Template', {
    setup(frm) {
        label_printing.ensure_template_styles();
        frm.set_query('source_doctype', () => ({filters: {istable: 0, issingle: 0}}));
        frm.set_query('source_child_doctype', () => ({
            query: 'label_printing.api.child_doctype_query',
            filters: {parent_doctype: frm.doc.source_doctype},
        }));
    },
    refresh(frm) {
        label_printing.setup_designer_tab(frm);
        frm.add_custom_button(__('Use a Stock Size'), () => label_printing.pick_stock_size(frm));
        if (frm.is_new()) frm.add_custom_button(__('Start from a Starter'), () => label_printing.new_from_starter());
        if (!frm.is_new()) {
            frm.add_custom_button(__('Version History'), () => label_printing.show_versions(frm));
            const approver = frappe.user.has_role('Label Printing Administrator') || frappe.user.has_role('System Manager');
            const set_status = status => frm.set_value('status', status).then(() => frm.save());
            if (frm.doc.status === 'Draft') frm.add_custom_button(__('Submit for Approval'), () => set_status('Pending Approval'));
            if (approver && ['Draft', 'Pending Approval'].includes(frm.doc.status)) {
                frm.add_custom_button(__('Approve and Activate'), () => set_status('Active')).removeClass('btn-default').addClass('btn-primary');
            }
            const color = {Active: 'green', Draft: 'orange', 'Pending Approval': 'blue', Archived: 'gray'}[frm.doc.status] || 'gray';
            frm.page.set_indicator(__(frm.doc.status) + ' · v' + (frm.doc.version || 1), color);
        }
        if (!frm.is_new()) {
            frm.add_custom_button(__('Validate Layout'), () => label_printing.validate_layout(frm), __('Design'));
        }
    },
    source_doctype(frm) {
        label_printing.refresh_designer_if_ready(frm);
        frm.set_value('source_child_doctype', '');
        frm.set_value('source_child_table', '');
        if (!frm.doc.source_doctype) return;
        // Convenience only: auto-fill when there is exactly one child table.
        // The dropdown itself is always filtered server-side (see setup above).
        frappe.call({
            method: 'label_printing.api.get_child_doctypes',
            args: {parent_doctype: frm.doc.source_doctype},
            callback(r) {
                const rows = r.message || [];
                if (rows.length === 1) {
                    frm.set_value('source_child_doctype', rows[0].value);
                    frm.set_value('source_child_table', rows[0].fieldname);
                }
            }
        });
    },
    source_child_doctype(frm) {
        if (!frm.doc.source_child_doctype) { frm.set_value('source_child_table', ''); label_printing.refresh_designer_if_ready(frm); return; }
        frappe.call({
            method: 'label_printing.api.get_child_doctypes',
            args: {parent_doctype: frm.doc.source_doctype},
            callback(r) {
                const row = (r.message || []).find(x => x.value === frm.doc.source_child_doctype);
                frm.set_value('source_child_table', row ? row.fieldname : '');
                label_printing.refresh_designer_if_ready(frm);
            }
        });
    },
    // A template being saved / activated changes which forms get Labels buttons.
    after_save() { label_printing._button_cache = {}; },
    printer(frm) { label_printing.validate_printer_width(frm); },
    number_of_ups(frm) { label_printing.validate_printer_width(frm); },
    media_type(frm) { label_printing.refresh_designer_if_ready(frm); },
    label_width_mm(frm) { label_printing.validate_printer_width(frm); label_printing.refresh_designer_if_ready(frm); },
    label_height_mm(frm) { label_printing.validate_printer_width(frm); label_printing.refresh_designer_if_ready(frm); }
});

label_printing.ensure_template_styles = function() {
    if (document.getElementById('label-printing-template-styles')) return;
    const style = document.createElement('style');
    style.id = 'label-printing-template-styles';
    style.textContent = `
        .lp-designer-message{padding:24px;text-align:center;border:1px dashed var(--border-color);border-radius:6px;color:var(--text-muted);background:var(--subtle-fg)}
    `;
    document.head.appendChild(style);
};

label_printing.setup_designer_tab = function(frm) {
    const field = frm.fields_dict && frm.fields_dict.designer_embed;
    if (!field) return;
    if (frm.__lp_designer_mounted_for === frm.doc.name && frm.__lp_designer_handle && field.$wrapper.find('.lp-designer').length) {
        return; // already mounted for this document, and still actually there -- don't reset zoom/undo/selection on every refresh
    }
    if (typeof label_printing.mount_designer !== 'function' || typeof label_printing.element_node !== 'function' || typeof label_printing.fetch_layout !== 'function') {
        field.$wrapper.html(`<div class="lp-designer-message" style="text-align:left">${__('The label designer could not start because this site is serving old scripts. On the server run: bench clear-cache, bench build --app label_printing, bench restart - then press Ctrl+Shift+R here.')}</div>`);
        return;
    }
    frm.__lp_designer_mounted_for = frm.doc.name;
    try {
        frm.__lp_designer_handle = label_printing.mount_designer(field.$wrapper, {
            ns: 'label_printing_designer_embed',
            get_doc: () => frm.doc,
            // The document's own fields plus (for per-row labels) its child
            // table's fields. This used to load ONLY the child DocType, so a
            // document-level template (no child DocType -- e.g. a Delivery
            // Note shipping label) had an empty field list.
            get_fields: async () => {
                const load = doctype => doctype ? frappe.call({method: 'label_printing.api.get_doctype_fields', args: {doctype}}).then(r => (r.message || []).map(f => Object.assign({group: doctype}, f)), () => []) : Promise.resolve([]);
                const [child, parent] = await Promise.all([load(frm.doc.source_child_doctype), load(frm.doc.source_doctype)]);
                // A field of the same name on both resolves to the row's value when printing, so list it once, under the child.
                const seen = new Set(child.map(f => f.value));
                return child.concat([{value: 'name', fieldname: 'name', label: __('ID'), group: frm.doc.source_doctype}], parent).filter((f, i) => i < child.length || !seen.has(f.value));
            },
            new_row: (values) => frm.add_child('objects', values),
            on_dirty: () => { frm.dirty(); frm.refresh_field('objects'); },
        });
        // Frappe's own ControlHTML.refresh_input() unconditionally re-renders
        // this field from df.options on every subsequent field-refresh cycle
        // (independent of the guard above), which would otherwise wipe out
        // the mounted designer and replace it with the stale placeholder
        // text. Disable it now that we own this field's content.
        field.refresh_input = function () {};
    } catch (e) {
        console.error(e);
        field.$wrapper.html(`<div class="lp-designer-message" style="color:var(--red-600,#c0392b);text-align:left;white-space:pre-wrap">${__('The designer failed to load.')}\n\n${frappe.utils.escape_html(e && e.stack || e)}</div>`);
        frm.__lp_designer_mounted_for = null;
    }
};

label_printing.refresh_designer_if_ready = function(frm) {
    if (frm.__lp_designer_handle) frm.__lp_designer_handle.refresh();
};

label_printing.validate_printer_width = function(frm) {
    if (!frm.doc.printer || !frm.doc.label_width_mm) return;
    frappe.db.get_value('Manage Printer', frm.doc.printer, 'maximum_print_width_mm', r => {
        const max_width = flt(r.message && r.message.maximum_print_width_mm);
        const cols = Math.max(1, cint(frm.doc.number_of_ups) || 1);
        const row_width = cols * flt(frm.doc.label_width_mm) + (cols - 1) * flt(frm.doc.horizontal_gap_mm);
        if ((frm.doc.page_format || 'Roll') !== 'Roll') return; // sheets go to a normal printer
        if (max_width && row_width > max_width + 0.01) frappe.msgprint({title:__('Label Width Exceeds Printer Capability'),indicator:'red',message:__('The label row is {0} mm wide ({1} across), more than the printer can print ({2} mm).',[row_width,cols,max_width])});
    });
};

label_printing.validate_layout = function(frm) {
    const w=flt(frm.doc.label_width_mm), h=flt(frm.doc.label_height_mm), errors=[];
    if (!w || !h) errors.push(__('Label Width and Label Height are required.'));
    if (flt(frm.doc.number_of_ups)<1) errors.push(__('Number of Ups must be at least 1.'));
    (frm.doc.objects||[]).forEach((o,i)=>{
        if(flt(o.x_mm)<0||flt(o.y_mm)<0) errors.push(__('Object {0}: X/Y cannot be negative.',[i+1]));
        if(flt(o.x_mm)+flt(o.width_mm)>w||flt(o.y_mm)+flt(o.height_mm)>h) errors.push(__('Object {0}: outside label bounds.',[i+1]));
        if(['Text','Barcode','DataMatrix','QR Code','PDF417','Aztec'].includes(o.object_type)&&!o.content&&!o.fieldname&&!o.fixed_text) errors.push(__('Object {0}: map an ERPNext field or enter a fixed value.',[i+1]));
    });
    frappe.msgprint({title:errors.length?__('Layout Warnings'):__('Layout Valid'),indicator:errors.length?'orange':'green',message:errors.length?errors.join('<br>'):__('No obvious layout errors were found.')});
};

// Common label stock sizes -> Label Width / Height.
label_printing.pick_stock_size = async function(frm) {
    const data = await frappe.call({method: 'label_printing.starters.get_starters'}).then(r => r.message);
    const sizes = (data && data.stock_sizes) || [];
    const d = new frappe.ui.Dialog({
        title: __('Label stock size'),
        fields: [{fieldname: 'size', fieldtype: 'Select', label: __('Size'), reqd: 1, options: sizes.map((s, i) => ({value: String(i), label: s.label})), default: '0',
            description: __('Sets the label size and, for multi-column rolls and sheets, the columns, rows, gaps and margins. Sheet margins vary by brand: print one test page on plain paper and adjust. Objects keep their positions.')}],
        primary_action_label: __('Apply'),
        async primary_action(values) {
            const size = sizes[cint(values.size)];
            d.hide();
            await frm.set_value('label_width_mm', size.width);
            await frm.set_value('label_height_mm', size.height);
            // Presets also set how labels sit on the roll / sheet.
            await frm.set_value('page_format', size.page || 'Roll');
            await frm.set_value('number_of_ups', size.cols || 1);
            await frm.set_value('sheet_rows', size.rows || 1);
            await frm.set_value('horizontal_gap_mm', size.hgap || 0);
            if (size.page) {
                await frm.set_value('vertical_gap_mm', size.vgap || 0);
                await frm.set_value('sheet_margin_left_mm', size.left || 0);
                await frm.set_value('sheet_margin_top_mm', size.top || 0);
            }
            const outside = (frm.doc.objects || []).filter(o => flt(o.x_mm) + flt(o.width_mm) > size.width || flt(o.y_mm) + flt(o.height_mm) > size.height).length;
            if (outside) frappe.msgprint(__('{0} object(s) now extend beyond the label. Move or resize them in the designer.', [outside]));
        },
    });
    d.show();
};

// Version history: every saved layout change is kept; any version can be
// restored (it becomes a new version).
label_printing.show_versions = async function(frm) {
    const rows = await frappe.call({method: 'label_printing.governance.get_versions', args: {template: frm.doc.name}}).then(r => r.message || []);
    const d = new frappe.ui.Dialog({title: __('Version history - {0}', [frm.doc.name]), fields: [{fieldtype: 'HTML', fieldname: 'body'}]});
    const $b = d.fields_dict.body.$wrapper;
    if (!rows.length) $b.html(`<p class="text-muted">${__('No versions stored yet. A version is kept each time the layout is saved.')}</p>`);
    rows.forEach((row, index) => {
        const $row = $(`<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-color)">
            <b style="min-width:42px">v${cint(row.version)}</b>
            <div style="flex:1"><div>${frappe.utils.escape_html(row.status || '')}${index === 0 ? ' · ' + __('current') : ''}</div>
            <div class="text-muted" style="font-size:12px">${frappe.utils.escape_html(row.saved_by || '')} · ${frappe.datetime.str_to_user(row.saved_on)}</div></div>
            ${index === 0 ? '' : `<button type="button" class="btn btn-xs btn-default">${__('Restore')}</button>`}</div>`);
        $row.find('button').on('click', () => {
            if (frm.is_dirty()) return frappe.msgprint(__('Save or discard your changes first.'));
            frappe.confirm(__('Restore the layout of version {0}? It is saved as a new version.', [cint(row.version)]), async () => {
                const out = await frappe.call({method: 'label_printing.governance.restore_version', args: {template: frm.doc.name, version_name: row.name}}).then(r => r.message);
                d.hide();
                await frm.reload_doc();
                if (frm.__lp_designer_handle) frm.__lp_designer_handle.refresh();
                frappe.show_alert({message: __('Restored as version {0} ({1})', [out.version, __(out.status)]), indicator: 'green'});
            });
        });
        $b.append($row);
    });
    d.show();
};
