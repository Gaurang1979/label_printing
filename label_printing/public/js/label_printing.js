frappe.provide("label_printing");

// Shared helpers used by the Print Label page (see page/print_label) and by
// Label Print Job's own buttons. Native ERPNext DocTypes are deliberately
// left untouched -- there is no per-doctype button injection here; all
// printing happens through the dedicated Print Label tool.

label_printing.get_default_printer = async function(frm, row=null) {
    const branch = (row && row.branch) || (frm && frm.doc.branch) || (frm && frm.doc.company_branch) || null;
    const warehouse = (row && (row.warehouse || row.set_warehouse || row.t_warehouse || row.s_warehouse)) || (frm && frm.doc.set_warehouse) || null;
    return await new Promise(resolve => frappe.call({method:"label_printing.api.get_default_printer", args:{branch, warehouse}, callback:r=>resolve(r.message)}));
};

label_printing.print_job = async function(frm,serials,options={}) {
    if(!serials||!serials.length) return frappe.msgprint(__("Select at least one serial number."));
    const row=options.row||null,source_doctype=options.source_doctype||(frm&&frm.doctype),source_name=options.source_name||(frm&&frm.doc.name);
    const printer=options.printer||null; // none given: the server picks one whose loaded roll fits
    const template=options.template||await new Promise(resolve=>frappe.call({method:"frappe.client.get_list",args:{doctype:"Label Template",filters:{source_doctype,status:"Active"},fields:["name"],order_by:"modified desc",limit_page_length:1},callback:r=>resolve((r.message||[])[0]&&r.message[0].name)}));
    if(!template) return frappe.throw(__("No Active Label Template exists for {0}.",[source_doctype]));

    if (!options.reprint) {
        const existing = await new Promise(resolve => frappe.call({
            method: "label_printing.print_api.find_open_job",
            args: {source_doctype, source_name, template},
            callback: r => resolve(r.message || null),
        }));
        if (existing) {
            const resume = await new Promise(resolve => frappe.confirm(
                __("There is an unfinished print job for this document with this template ({0}). Resume printing the remaining labels instead of starting a new job?", [existing]),
                () => resolve(true), () => resolve(false)
            ));
            if (resume) return label_printing.execute_job_by_name(existing, frm, {on_progress:options.on_progress});
        }
    }

    const job=await new Promise((resolve,reject)=>frappe.call({method:"label_printing.print_api.create_print_job",args:{source_doctype,source_name,template,printer,serials,child_table:options.child_table||null,child_row_idx:row?row.idx:null,reprint:!!options.reprint,reprint_reason:options.reprint_reason||null,allow_size_mismatch:options.allow_size_mismatch?1:0},callback:r=>r.message?resolve(r.message):reject(new Error(__("Unable to create print job."))),error:reject}));
    const outcome=await label_printing.execute_job_by_name(job,null,{on_progress:options.on_progress});return Object.assign({job},outcome||{});
};

// Sends every Pending/Failed/Paused item in a job through Zebra Browser
// Print, marking each as printed/failed as it goes. Safe to call again on
// the same job at any time -- it always picks up only what's left, so a
// printer running out of stock or losing connection mid-batch never causes
// re-printed duplicates; the next call (from the same Print button on the
// Print Label page, or "Print / Resume" on the job itself) simply
// continues from there.
//
// Resolves to {printed, failed, error}. Never leaves the caller hanging:
// every failure path (agent not running, printer not found, send error)
// is reported to the user and the promise still resolves.
label_printing.execute_job_by_name = async function(job_name, frm=null, opts={}) {
    const bp = label_printing.browser_print;
    const result = {printed: 0, failed: 0, error: null};
    const fail = (title, message) => {
        result.error = message;
        frappe.msgprint({title, indicator: "red", message: frappe.utils.escape_html(message)});
        return result;
    };

    const job = await frappe.call({method:"frappe.client.get", args:{doctype:"Label Print Job", name:job_name}}).then(r=>r.message);
    if (!job) return fail(__("Label Print Job"), __("Print Job {0} could not be loaded.", [job_name]));
    const rows = (job.items || []).filter(r => ["Pending","Failed","Paused"].includes(r.status));
    if (!rows.length) { frappe.show_alert({message:__("Nothing left to print in {0}.", [job.name]), indicator:"blue"}); return result; }

    const printer = await frappe.call({method:"label_printing.api.get_printer", args:{printer:job.printer}}).then(r=>r.message);
    const media = await frappe.call({method:"label_printing.print_api.get_job_media", args:{job:job.name}}).then(r=>r.message, () => null) || {kind:"roll", ups:1};
    if (media.kind === "sheet") {
        return fail(__("This label prints on sheets"), __("The template of Print Job {0} is laid out on sheets for a normal printer. Choose PDF as the output (or Print as PDF on the job).", [job.name]));
    }
    const ups = Math.max(1, cint(media.ups) || 1);

    // Network printers are driven by the server: it renders and sends every
    // pending label itself and reports back.
    if (printer && printer.connection_type === label_printing.SERVER_CONNECTION) {
        try {
            const out = await frappe.call({method:"label_printing.print_api.print_job_on_server", args:{job:job.name}}).then(r=>r.message) || {};
            result.printed = out.printed || 0; result.failed = out.failed || 0;
            for (let n = 0; n < result.printed; n++) if (opts.on_progress) opts.on_progress();
            if (out.error) fail(__("Printing stopped"), __("{0} of {1} label(s) printed, then: {2} Fix the printer and use Print / Resume on Label Print Job {3} to continue.", [result.printed, rows.length, out.error, job.name]));
        } catch (e) {
            fail(__("Printing failed"), (e && e.message) || __("The server could not print Label Print Job {0}.", [job.name]));
        }
        if (frm) await frm.reload_doc();
        else if (!result.error) frappe.show_alert({message:__("{0} label(s) sent to {1}", [result.printed, printer.printer_name || job.printer]), indicator:"green"});
        return result;
    }

    // Find the device BEFORE touching any label, so "Browser Print isn't
    // running" / "printer name is wrong" is one clear message and leaves
    // the job untouched (still resumable) rather than marking labels failed.
    let device;
    try {
        device = await bp.resolve_device(printer);
    } catch (e) {
        return fail(__("Cannot reach the label printer"), __("{0} Print Job {1} was kept; use Print / Resume on it once this is fixed.", [(e && e.message) || String(e), job.name]));
    }

    // A multi-column roll prints `ups` labels side by side in one go, so
    // labels are sent (and then marked) one physical row at a time.
    for (let start = 0; start < rows.length; start += ups) {
        const chunk = rows.slice(start, start + ups);
        const names = chunk.map(r => r.serial_no).join(", ");
        let sent = false;
        try {
            const zpl = await frappe.call({method:"label_printing.print_api.get_label_zpl", args:{job:job.name, row_names:chunk.map(r => r.name)}}).then(r=>r.message);
            await bp.send(device, zpl);
            sent = true;
            for (const row of chunk) {
                await frappe.call({method:"label_printing.print_api.mark_printed", args:{job:job.name, serial_no:row.serial_no, row_name:row.name}});
                result.printed++;
                if (opts.on_progress) opts.on_progress(row.serial_no);
            }
        } catch (e) {
            const message = (e && e.message) || String(e);
            if (sent) {
                // The labels physically printed; only the bookkeeping failed.
                // Don't mark them failed (that would reprint them on resume).
                fail(__("Label printed, but could not be recorded"), __("{0} was sent to the printer, but updating Print Job {1} failed: {2}", [names, job.name, message]));
                break;
            }
            result.failed += chunk.length;
            for (const row of chunk) {
                try {
                    await frappe.call({method:"label_printing.print_api.mark_failed", args:{job:job.name, serial_no:row.serial_no, row_name:row.name, error_message:message}});
                } catch (e2) { console.error(e2); }
            }
            fail(__("Printing stopped"), __("Printing stopped at {0}: {1} Fix the printer and try again (or use Print / Resume on Label Print Job {2}) to continue with what's left.", [names, message, job.name]));
            break;
        }
    }
    if (frm) await frm.reload_doc();
    else if (!result.error) frappe.show_alert({message:__("{0} label(s) sent to {1}", [result.printed, device.name || job.printer]), indicator:"green"});
    return result;
};

// Sends one small test label straight to a Manage Printer's device. Used by
// Manage Printer > Diagnostics > Test Print to prove the whole chain
// (browser -> Zebra Browser Print -> printer) independent of any template.
label_printing.SERVER_CONNECTION = "Network - Direct from Server";

label_printing.test_print = async function(printer) {
    // The test label is built on the server exactly like a real label, so it
    // carries the same darkness / speed / media settings a real one would.
    // Save the printer first: the server reads the saved record.
    const bp = label_printing.browser_print;
    try {
        const out = await frappe.call({method:"label_printing.print_api.test_label", args:{printer:printer.name}}).then(r => r.message);
        let target;
        if (out.sent) {
            target = `${out.printer.ip_address || ""}:${cint(out.printer.port) || 9100}`;
        } else {
            const device = await bp.resolve_device(out.printer);
            await bp.send(device, out.code);
            target = device.name || device.uid || "";
        }
        const own = (out.printer.settings_source || "") !== "ERPNext settings";
        frappe.msgprint({title:__("Test Print"), indicator:"green", message:
            __("Test label sent to {0}.", [frappe.utils.escape_html(target)]) + "<br><br>" +
            (own ? __("It used the printer's own darkness and print method. If it came out blank, set Darkness, Speed and Media Settings to ERPNext settings, choose the Print Method, set Darkness to 25, save and test again.")
                 : __("It used ERPNext settings: darkness {0}, {1}. If it is blank or faint, raise Darkness (max 30), save and test again.", [cint(out.printer.darkness), frappe.utils.escape_html(out.printer.print_method || "")]))});
    } catch (e) {
        if (e && e.message) frappe.msgprint({title:__("Test Print failed"), indicator:"red", message:frappe.utils.escape_html(e.message)});
    }
};

// PDF equivalent of print_job -- same signature, same job creation/resume
// logic, but renders to PDF for a normal printer instead of sending ZPL to
// a Zebra via Browser Print. Drop-in alternative: call this instead of (or
// alongside) print_job anywhere a "Print" button already calls it.
label_printing.print_job_pdf = async function(frm,serials,options={}) {
    options = Object.assign({}, options, {allow_size_mismatch: true}); // a PDF does not use the label printer's roll
    if(!serials||!serials.length) return frappe.msgprint(__("Select at least one serial number."));
    const row=options.row||null,source_doctype=options.source_doctype||(frm&&frm.doctype),source_name=options.source_name||(frm&&frm.doc.name);
    const printer=options.printer||null; // none given: the server picks one whose loaded roll fits
    const template=options.template||await new Promise(resolve=>frappe.call({method:"frappe.client.get_list",args:{doctype:"Label Template",filters:{source_doctype,status:"Active"},fields:["name"],order_by:"modified desc",limit_page_length:1},callback:r=>resolve((r.message||[])[0]&&r.message[0].name)}));
    if(!template) return frappe.throw(__("No Active Label Template exists for {0}.",[source_doctype]));

    if (!options.reprint) {
        const existing = await new Promise(resolve => frappe.call({
            method: "label_printing.print_api.find_open_job",
            args: {source_doctype, source_name, template},
            callback: r => resolve(r.message || null),
        }));
        if (existing) {
            const resume = await new Promise(resolve => frappe.confirm(
                __("There is an unfinished print job for this document with this template ({0}). Resume printing the remaining labels instead of starting a new job?", [existing]),
                () => resolve(true), () => resolve(false)
            ));
            if (resume) return label_printing.execute_job_pdf_by_name(existing, frm, {on_progress:options.on_progress});
        }
    }

    const job=await new Promise((resolve,reject)=>frappe.call({method:"label_printing.print_api.create_print_job",args:{source_doctype,source_name,template,printer,serials,child_table:options.child_table||null,child_row_idx:row?row.idx:null,reprint:!!options.reprint,reprint_reason:options.reprint_reason||null,allow_size_mismatch:options.allow_size_mismatch?1:0},callback:r=>r.message?resolve(r.message):reject(new Error(__("Unable to create print job."))),error:reject}));
    const outcome=await label_printing.execute_job_pdf_by_name(job,null,{on_progress:options.on_progress});return Object.assign({job},outcome||{});
};

// Renders a PDF (one page per pending label, sized to the template) for
// printing on any normal printer. The PDF is fetched first, so a server
// error (unsupported object type, missing barcode library, ...) is shown
// as a readable message instead of a broken tab, and it is opened from a
// real click on "Open PDF" so popup blockers don't swallow it. There is no
// callback confirming a browser print dialog actually completed, so --
// unlike the Zebra path -- the user confirms, and then every label in the
// PDF is marked printed via the same mark_printed call the Zebra path uses.
label_printing.execute_job_pdf_by_name = async function(job_name, frm=null, opts={}) {
    return label_printing.execute_jobs_pdf([job_name], frm, opts);
};

// One PDF for one or several Print Jobs (batch printing puts every
// document's labels in a single file, so there is one print dialog).
label_printing.execute_jobs_pdf = async function(job_names, frm=null, opts={}) {
    const result = {printed: 0, failed: 0, error: null};
    const pending = []; // [{job, row}]
    for (const name of job_names) {
        const job = await frappe.call({method:"frappe.client.get", args:{doctype:"Label Print Job", name}}).then(r=>r.message);
        (job && job.items || []).filter(r => ["Pending","Failed","Paused"].includes(r.status)).forEach(row => pending.push({job: name, row}));
    }
    if (!pending.length) { frappe.msgprint(__("There are no pending labels.")); return result; }

    // Sheets: let the operator start at a later position to use up a partly used sheet.
    let start = 1;
    const media = await frappe.call({method:"label_printing.print_api.get_job_media", args:{job:job_names[0]}}).then(r=>r.message, () => null);
    if (media && media.kind === "sheet" && media.per_page > 1) {
        start = await new Promise(resolve => {
            let done = false;
            const d = new frappe.ui.Dialog({
                title: __("Sheet of {0} labels ({1} across, {2} down)", [media.per_page, media.cols, media.rows]),
                fields: [{fieldname:"start", fieldtype:"Int", label:__("Start at label position"), default:1, reqd:1,
                    description:__("1 is the top-left label; positions count across, then down. Use a higher number to continue a partly used sheet.")}],
                primary_action_label: __("Create PDF"),
                primary_action(values) { done = true; d.hide(); resolve(Math.min(media.per_page, Math.max(1, cint(values.start) || 1))); },
            });
            d.onhide = () => { if (!done) resolve(null); };
            d.show();
        });
        if (start === null) return result;
    }

    let url;
    try {
        const arg = job_names.length === 1 ? job_names[0] : JSON.stringify(job_names);
        const res = await fetch("/api/method/label_printing.print_api.get_job_pdf", {
            method: "POST", credentials: "same-origin",
            headers: {"X-Frappe-CSRF-Token": frappe.csrf_token || "", "Content-Type": "application/x-www-form-urlencoded"},
            body: "job=" + encodeURIComponent(arg) + "&start=" + start,
        });
        const type = res.headers.get("Content-Type") || "";
        if (!res.ok || !type.includes("pdf")) {
            let message = `HTTP ${res.status}`;
            try {
                const data = await res.json();
                const msgs = JSON.parse(data._server_messages || "[]").map(m => { try { return JSON.parse(m).message; } catch (e) { return m; } });
                message = msgs.join("\n") || data.exception || message;
            } catch (e) { /* keep the HTTP status */ }
            throw new Error(message);
        }
        url = URL.createObjectURL(await res.blob());
    } catch (e) {
        result.error = (e && e.message) || String(e);
        frappe.msgprint({title:__("Could not create the label PDF"), indicator:"red", message:result.error});
        return result;
    }

    const printed = await new Promise(resolve => {
        let answered = false;
        const d = new frappe.ui.Dialog({
            title: __("Print labels as PDF"),
            fields: [{fieldtype:"HTML", fieldname:"body", options:`<p>${media && media.kind === "sheet" ? __("{0} label(s) are ready, laid out on sheets.", [pending.length]) : __("{0} label(s) are ready at the exact label size.", [pending.length])}</p>
                <p><a class="btn btn-default btn-sm" href="${url}" target="_blank" rel="noopener">${__("Open PDF")}</a></p>
                <p class="text-muted">${__("In the print dialog choose the matching paper size and 100% / Actual size (no scaling, no 'fit to page'). Once it has printed, mark the labels as printed.")}</p>`}],
            primary_action_label: __("Mark as Printed"),
            primary_action() { answered = true; d.hide(); resolve(true); },
            secondary_action_label: __("Not Printed"),
            secondary_action() { answered = true; d.hide(); resolve(false); },
        });
        d.onhide = () => { if (!answered) resolve(false); };
        d.show();
        window.open(url, "_blank"); // best effort; the button above is the reliable path
    });
    if (printed) {
        for (const item of pending) {
            try {
                await frappe.call({method:"label_printing.print_api.mark_printed", args:{job:item.job, serial_no:item.row.serial_no, row_name:item.row.name}});
                result.printed++;
                if (opts.on_progress) opts.on_progress(item.row.serial_no);
            } catch (e) { result.error = (e && e.message) || String(e); break; }
        }
    }
    if (frm) await frm.reload_doc();
    frappe.show_alert({message: printed ? __("Labels marked as printed") : __("Left as pending -- open the Label Print Job to print it later"), indicator: printed ? "green" : "orange"});
    return result;
};

label_printing.preview_pending = async function(frm) {
    const row = (frm.doc.items || []).find(r => ["Pending","Failed","Paused"].includes(r.status));
    if (!row) return frappe.msgprint(__("There are no pending labels."));
    const r = await frappe.call({method:"label_printing.print_api.get_label_zpl", args:{job:frm.doc.name, serial_no:row.serial_no, row_name:row.name}});
    const d = new frappe.ui.Dialog({title:__("Printer code - {0}",[row.serial_no]), fields:[{fieldname:"zpl",fieldtype:"Code",options:"Text",read_only:1}], primary_action_label:__("Close"), primary_action(){d.hide();}});
    d.set_value("zpl", r.message || ""); d.show();
};

label_printing.get_serials_from_bundle = function(frm,row) {
    if(!row||!row.serial_and_batch_bundle) return Promise.resolve([]);
    return new Promise(resolve=>frappe.call({method:"frappe.client.get",args:{doctype:"Serial and Batch Bundle",name:row.serial_and_batch_bundle},callback:r=>resolve((r.message&&r.message.entries||[]).filter(e=>e.serial_no).map(e=>e.serial_no))}));
};

// Resolves a row's serial numbers regardless of which ERPNext storage style is
// active: the v15+/v16 default "Serial and Batch Bundle" link, or the legacy
// "Use Serial / Batch Fields" plain-text serial_no column some sites re-enable.
label_printing.get_row_serials = async function(row) {
    if (!row) return [];
    if (row.serial_and_batch_bundle) {
        return await label_printing.get_serials_from_bundle(null, row);
    }
    if (row.serial_no) {
        return String(row.serial_no).split(/[,\n]/).map(s => s.trim()).filter(Boolean);
    }
    return [];
};

// True when the row is meant to carry serial numbers at all -- i.e. it has
// a Serial and Batch Bundle link or a legacy serial_no text field. Used to
// tell "this row should have serials but we couldn't read them" (an error
// worth surfacing) apart from "this row simply isn't serial-tracked"
// (fine -- one label per row).
label_printing.row_is_serial_tracked = function (row) {
    return !!(row && (row.serial_and_batch_bundle || row.serial_no));
};

label_printing.resolve_row_identities = async function(row, parent_name) {
    const serials = await label_printing.get_row_serials(row);
    if (serials.length) return serials;
    if (label_printing.row_is_serial_tracked(row)) {
        // The row is serial-tracked but we couldn't resolve any serials
        // (e.g. the bundle has no entries yet). Return nothing rather than
        // inventing an identity -- never fall back to row.name here, which
        // is Frappe's internal random hash for the child row and would get
        // printed on the label as if it were a real serial number.
        return [];
    }
    // Not serial-tracked at all: one label per row, identified readably by
    // the parent document and row number.
    if (!row) return [];
    return [`${parent_name || row.parent || ''}-${row.idx}`.replace(/^-/, '')];
};

// ---- Print buttons on every document form --------------------------------
// Any DocType with at least one Active Label Template gets a "Labels"
// button group on its form (e.g. "Print Shipping Label" on Delivery Note)
// -- purely data-driven from Label Template, no per-DocType code.
//  - Document-level template (no child DocType): asks how many labels and
//    where to print, then prints straight from the form.
//  - Per-row / per-serial template: opens the Print Label tool with this
//    document and template already chosen, to pick rows / serials.
label_printing._button_cache = label_printing._button_cache || {};
label_printing.LABEL_DOCTYPES = ["Label Template", "Label Template Object", "Manage Printer", "Label Print Job", "Label Print Job Item", "Label Print Log", "Label Template Version", "Label Printer Rule"];

label_printing.get_print_buttons = function(doctype) {
    if (!label_printing._button_cache[doctype]) {
        label_printing._button_cache[doctype] = frappe.call({method:"label_printing.api.get_print_buttons", args:{doctype}})
            .then(r => r.message || [], () => []);
    }
    return label_printing._button_cache[doctype];
};

label_printing.print_document_label = async function(frm, template) {
    let default_copies = 1;
    try {
        const plan = await frappe.call({method:"label_printing.planning.get_print_plan", args:{template:template.name, source_doctype:frm.doctype, source_name:frm.doc.name}}).then(r=>r.message);
        default_copies = Math.max(1, cint(plan && plan.default_copies) || 1);
    } catch (e) { /* fall back to 1 */ }
    let choice = {printers: [], default: null, label: {}};
    try {
        choice = await frappe.call({method:"label_printing.governance.get_printer_options", args:{template:template.name, source_doctype:frm.doctype, source_name:frm.doc.name}}).then(r=>r.message) || choice;
    } catch (e) { /* the server still picks a fitting printer */ }
    const d = new frappe.ui.Dialog({
        title: template.print_button_label || template.name,
        fields: [
            {fieldname:"printer", fieldtype:"Select", label:__("Printer"), options:choice.printers.map(p => ({value:p.name, label:label_printing.printer_option_label(p)})), default:choice.default,
                depends_on:"eval:doc.output=='zebra'", description:__("Each printer shows the label size loaded in it.")},
            {fieldname:"copies", fieldtype:"Int", label:__("Number of Labels"), default:default_copies, reqd:1, description:__("e.g. one per carton / pallet")},
            {fieldname:"output", fieldtype:"Select", label:__("Print to"), options:[{value:"zebra", label:__("Label printer")}, {value:"pdf", label:__("PDF (any normal printer)")}], default:(template.page_format && template.page_format !== "Roll") ? "pdf" : "zebra", reqd:1},
        ],
        primary_action_label: __("Print"),
        async primary_action(values) {
            const chosen = choice.printers.find(p => p.name === values.printer) || null;
            if (values.output !== "pdf" && (await label_printing.confirm_printer_size(chosen, choice.label)) === "cancel") return;
            d.hide();
            const n = Math.max(1, cint(values.copies) || 1);
            const ids = label_printing.make_ids(frm.doc.name, n);
            const fn = values.output === "pdf" ? label_printing.print_job_pdf : label_printing.print_job;
            await fn(null, ids, {
                source_doctype: frm.doctype, source_name: frm.doc.name,
                template: template.name, printer: values.printer || null,
            });
        },
    });
    d.show();
};

label_printing.add_form_buttons = async function(frm) {
    if (!frm || !frm.doctype || frm.is_new() || frm.meta.istable || label_printing.LABEL_DOCTYPES.includes(frm.doctype)) return;
    const docname = frm.doc.name;
    const templates = await label_printing.get_print_buttons(frm.doctype);
    label_printing.register_auto_print(frm.doctype, templates);
    if (!templates.length || !frm.doc || frm.doc.name !== docname || frm.is_new()) return;
    templates.filter(t => label_printing.matches(t.print_condition, frm.doc)).forEach(t => {
        frm.add_custom_button(t.print_button_label || t.name, () => {
            if (frm.is_dirty()) return frappe.msgprint(__("Save the document before printing labels."));
            if (t.source_child_table) {
                frappe.route_options = {doctype: frm.doctype, template: t.name, doc_name: frm.doc.name};
                frappe.set_route("print-label");
            } else {
                label_printing.print_document_label(frm, t);
            }
        }, __("Labels"));
    });
};

// This file is embedded in several places (the global include, the app's
// pages and its own forms), so it can run more than once in a session.
// Namespaced handlers are replaced, never stacked.
$(document).off("form-refresh.label_printing").on("form-refresh.label_printing", (e, frm) => {
    label_printing.add_form_buttons(frm).catch(err => console.error(err));
});

// Label identities for `count` labels: "DN-0001" for one, "DN-0001-1",
// "DN-0001-2", ... for several. Mirrors planning.make_ids on the server.
label_printing.make_ids = function(base, count) {
    count = Math.max(0, Math.min(1000, cint(count)));
    if (count === 1) return [base];
    return Array.from({length: count}, (_, i) => `${base}-${i + 1}`);
};

// ---- Batch printing: one template, many documents -------------------------
// Creates the Print Jobs on the server (each document's quantity rule
// decides how many labels; labels already printed are skipped) and then
// prints them: thermal jobs one after another with a progress bar, PDF as
// a single file.
label_printing.batch_print = async function(doctype, names, template, output, opts={}) {
    const out = await frappe.call({
        method: "label_printing.planning.create_batch_jobs",
        args: {template, source_doctype: doctype, names, include_printed: opts.include_printed ? 1 : 0},
        freeze: !opts.quiet, freeze_message: __("Preparing labels..."),
    }).then(r => r.message);
    if (!out || !out.jobs.length) {
        if (!opts.quiet) frappe.msgprint(__("Nothing to print: every label for the selected document(s) has already been printed. Tick 'Print again' to reprint them."));
        return {printed: 0, labels: 0};
    }
    let printed = 0, error = null;
    if (output === "pdf") {
        const res = await label_printing.execute_jobs_pdf(out.jobs);
        printed = res.printed; error = res.error;
    } else {
        const title = __("Printing labels");
        for (const job of out.jobs) {
            const res = await label_printing.execute_job_by_name(job, null, {on_progress: () => { printed++; if (!opts.quiet) frappe.show_progress(title, printed, out.labels, __("{0} of {1}", [printed, out.labels])); }});
            if (res && res.error) { error = res.error; break; } // the remaining jobs stay queued and can be resumed
        }
        if (!opts.quiet) frappe.hide_progress();
    }
    if (!error) {
        frappe.show_alert({message: __("{0} label(s) printed for {1} document(s)", [printed, names.length - out.skipped.length]) + (out.skipped.length ? " · " + __("{0} skipped (nothing to print)", [out.skipped.length]) : ""), indicator: "green"});
    }
    return {printed, labels: out.labels, error, jobs: out.jobs};
};

label_printing.batch_print_dialog = function(doctype, names, templates) {
    const d = new frappe.ui.Dialog({
        title: __("Print labels for {0} document(s)", [names.length]),
        fields: [
            {fieldname:"template", fieldtype:"Select", label:__("Label"), reqd:1, options:templates.map(t => ({value:t.name, label:t.print_button_label || t.name})), default:templates[0].name},
            {fieldname:"output", fieldtype:"Select", label:__("Print to"), reqd:1, options:[{value:"zebra", label:__("Label printer")}, {value:"pdf", label:__("PDF (any normal printer)")}], default:"zebra"},
            {fieldname:"include_printed", fieldtype:"Check", label:__("Print again labels that were already printed")},
            {fieldtype:"HTML", options:`<p class="text-muted" style="font-size:12px">${__("Each document prints the number of labels set by the template's Label Quantity rule. To choose rows or quantities by hand, use the Print Label tool.")}</p>`},
        ],
        primary_action_label: __("Print"),
        async primary_action(values) {
            d.hide();
            await label_printing.batch_print(doctype, names, values.template, values.output, {include_printed: values.include_printed});
        },
    });
    d.show();
};

// "Print Labels" in the Actions menu of any list view whose DocType has an
// Active Label Template. There is no per-DocType code: on every route
// change to a list, the list gets the menu item once.
label_printing.add_list_action = async function() {
    const route = frappe.get_route() || [];
    if (route[0] !== "List" || !route[1] || label_printing.LABEL_DOCTYPES.includes(route[1])) return;
    const doctype = route[1];
    const templates = await label_printing.get_print_buttons(doctype);
    if (!templates.length) return;
    for (let attempt = 0; attempt < 20; attempt++) { // the list view object appears a moment after the route
        const list = window.cur_list;
        if (list && list.doctype === doctype && list.page && list.page.add_actions_menu_item) {
            if (list.__label_printing_action) return;
            list.__label_printing_action = true;
            list.page.add_actions_menu_item(__("Print Labels"), () => {
                const names = (list.get_checked_items() || []).map(d => d.name);
                if (!names.length) return frappe.msgprint(__("Tick the documents to print labels for."));
                label_printing.batch_print_dialog(doctype, names, templates);
            }, false);
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
};
$(document).off("page-change.label_printing").on("page-change.label_printing", () => { label_printing.add_list_action().catch(err => console.error(err)); });

// ---- Auto-print on submit (browser-connected printers) ----------------------
// Templates with "Print Automatically on Submit" whose printer is a
// network printer are printed by the server (auto_print.py). The ones on
// a Zebra Browser Print printer can only be reached from this browser, so
// they are printed here, right after the submit succeeds.
label_printing._auto_print_registered = label_printing._auto_print_registered || {};
label_printing.register_auto_print = function(doctype, templates) {
    if (label_printing._auto_print_registered[doctype] || !templates.some(t => cint(t.auto_print_on_submit))) return;
    label_printing._auto_print_registered[doctype] = true;
    frappe.ui.form.on(doctype, {
        async on_submit(frm) {
            const current = (await label_printing.get_print_buttons(doctype)).filter(t => cint(t.auto_print_on_submit));
            for (const t of current) {
                try {
                    if (!label_printing.matches(t.print_condition, frm.doc)) continue;
                    const printer = await frappe.call({method:"label_printing.governance.resolve_printer_for", args:{template:t.name, source_doctype:doctype, source_name:frm.doc.name}}).then(r=>r.message);
                    if (!printer || printer.connection_type === label_printing.SERVER_CONNECTION) continue; // the server prints these
                    await label_printing.batch_print(doctype, [frm.doc.name], t.name, "zebra", {quiet: true});
                } catch (e) { console.error(e); }
            }
        },
    });
};

// ---- Starter templates -------------------------------------------------------
label_printing.new_from_starter = async function() {
    const data = await frappe.call({method:"label_printing.starters.get_starters"}).then(r => r.message);
    const starters = (data && data.starters) || [];
    const d = new frappe.ui.Dialog({
        title: __("New label from a starter"),
        fields: [
            {fieldname:"starter", fieldtype:"Select", label:__("Starter"), reqd:1, options:starters.map(s => ({value:s.value, label:`${__(s.title)} — ${__(s.description)}`})), default:starters[0] && starters[0].value},
            {fieldname:"printer", fieldtype:"Link", options:"Manage Printer", label:__("Printer"), reqd:1, get_query:() => ({filters:{enabled:1}})},
            {fieldname:"template_name", fieldtype:"Data", label:__("Template Name"), description:__("Leave blank to use the starter's name.")},
            {fieldtype:"HTML", options:`<p class="text-muted" style="font-size:12px">${__("Creates a Draft template you can adjust in the designer. Set it to Active when it is ready to print.")}</p>`},
        ],
        primary_action_label: __("Create"),
        async primary_action(values) {
            const out = await frappe.call({method:"label_printing.starters.create_from_starter", args:values}).then(r => r.message);
            d.hide();
            if (out.skipped_fields && out.skipped_fields.length) {
                frappe.msgprint(__("Some fields do not exist on this site and were left out: {0}", [out.skipped_fields.join(", ")]));
            }
            frappe.set_route("Form", "Label Template", out.name);
        },
    });
    d.show();
};

// Client-side twin of layout.evaluate_condition, for a template's "Use
// This Template Only When" against the open form (document fields only;
// linked-document conditions are decided on the server and count as a
// match here). Malformed text counts as a match, as on the server.
label_printing.matches = function(expression, doc) {
    expression = (expression || "").trim();
    if (!expression || !doc) return true;
    const number = v => { const n = parseFloat(String(v).replace(/,/g, "")); return isNaN(n) || !/^-?[\d.,]+$/.test(String(v).trim()) ? null : n; };
    return expression.split(/\s+and\s+/i).every(clause => {
        const m = clause.match(/^\s*(!)?\s*([A-Za-z_][\w.]*)\s*(?:(==|=|!=|>=|<=|>|<|not\s+in|in|contains)\s*(.*))?$/i);
        if (!m || m[2].includes(".")) return true;
        const value = doc[m[2]];
        const empty = value === undefined || value === null || value === "" || value === 0;
        let ok;
        if (!m[3]) ok = !empty;
        else {
            const op = m[3].toLowerCase().replace(/\s+/g, " ");
            const expected = (m[4] || "").trim().replace(/^["']|["']$/g, "");
            const text = value == null ? "" : String(value).trim();
            const left = number(value), right = number(expected), numeric = left !== null && right !== null;
            const a = numeric ? left : text.toLowerCase(), b = numeric ? right : expected.toLowerCase();
            if (op === "=" || op === "==") ok = a === b;
            else if (op === "!=") ok = a !== b;
            else if (op === ">") ok = a > b; else if (op === "<") ok = a < b;
            else if (op === ">=") ok = a >= b; else if (op === "<=") ok = a <= b;
            else if (op === "in" || op === "not in") {
                const options = expected.split(",").map(o => o.trim().replace(/^["']|["']$/g, "").toLowerCase());
                ok = options.includes(text.toLowerCase()) === (op === "in");
            } else ok = text.toLowerCase().includes(expected.toLowerCase());
        }
        return m[1] ? !ok : ok;
    });
};

// ---- choosing a printer by the label size loaded in it --------------------------
// One workstation can have several printers, each with a different roll.
// label_printing.governance.get_printer_options returns every enabled
// printer with its loaded size and whether it fits the template.
label_printing.printer_option_label = function(p) {
    const name = p.printer_name || p.name;
    if (!p.loaded) return `${name} - ${__("label size not recorded")}`;
    return `${name} - ${p.loaded} ${__("loaded")}${p.loaded_label_note ? " (" + p.loaded_label_note + ")" : ""}${p.matches === false ? " - " + __("WRONG SIZE") : ""}`;
};

// Before printing on a printer whose recorded roll does not fit the label:
// resolves "cancel", "print" (print anyway) or "updated" (the roll was
// changed; the printer's loaded size has been set to the label's).
label_printing.confirm_printer_size = function(printer, label) {
    if (!printer || printer.matches !== false) return Promise.resolve("print");
    return new Promise(resolve => {
        let answered = false;
        const size = `${label.width} x ${label.height} mm`;
        const d = new frappe.ui.Dialog({
            title: __("Wrong label size in the printer"),
            fields: [{fieldtype:"HTML", options:`<p>${__("Printer {0} has {1} labels loaded, but this label is {2}.", [`<b>${frappe.utils.escape_html(printer.printer_name || printer.name)}</b>`, `<b>${frappe.utils.escape_html(printer.loaded)}</b>`, `<b>${size}</b>`])}</p>
                <p class="text-muted">${__("Choose another printer, or if you have just put a {0} roll in this printer, say so and it will be remembered.", [size])}</p>`}],
            primary_action_label: __("I loaded {0} labels", [size]),
            async primary_action() {
                answered = true; d.hide();
                try {
                    await frappe.call({method:"label_printing.governance.set_loaded_label_size", args:{printer:printer.name, width:label.width, height:label.height}});
                    resolve("updated");
                } catch (e) { resolve("cancel"); }
            },
            secondary_action_label: __("Cancel"),
            secondary_action() { answered = true; d.hide(); resolve("cancel"); },
        });
        d.onhide = () => { if (!answered) resolve("cancel"); };
        d.show();
    });
};
