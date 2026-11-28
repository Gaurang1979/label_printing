// The shared scripts are embedded from source so this page never depends on cached /assets files.
{% include "label_printing/public/js/label_printing.js" %}
{% include "label_printing/public/js/browser_print.js" %}

// Label Printing home page: printer status, today's numbers, quick actions,
// unfinished jobs (with Resume), a 14-day chart and recent jobs. All data
// comes from one call to label_printing.api.get_dashboard_data.
frappe.pages['label-printing-home'].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({ parent: wrapper, title: __('Label Printing'), single_column: true });
    const $root = $(wrapper).find('.layout-main-section');
    const esc = v => frappe.utils.escape_html(String(v == null ? '' : v));
    const go = route => frappe.set_route(route);

    const lp = window.label_printing || {};
    if (!(lp.browser_print && typeof lp.browser_print.list_devices === 'function') || typeof lp.execute_job_by_name !== 'function' || typeof lp.new_from_starter !== 'function') {
        $root.html(`<div style="max-width:760px;padding:16px;border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg)">
            <h5>${__('Label Printing was updated, but this site is still serving old scripts')}</h5>
            <p>${__('On the server, run these, then press Ctrl+Shift+R in the browser:')}</p>
            <pre>bench --site ${frappe.boot.sitename || '&lt;site&gt;'} clear-cache\nbench build --app label_printing\nbench restart</pre></div>`);
        return;
    }

    page.set_primary_action(__('Print Labels'), () => go('print-label'), 'printer');
    page.set_secondary_action(__('Refresh'), () => load());

    $root.html(`
<style>
.lph{display:flex;flex-direction:column;gap:14px;max-width:1200px}
.lph-status{display:flex;align-items:center;gap:10px;padding:10px 14px;border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg);flex-wrap:wrap}
.lph-status .lph-dot{width:10px;height:10px;border-radius:50%;background:var(--gray-400,#aaa);flex:none}
.lph-status.ok .lph-dot{background:var(--green-500,#28a745)}.lph-status.bad .lph-dot{background:var(--red-500,#e24c4c)}
.lph-status .lph-status-text{flex:1;min-width:200px}
.lph-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.lph-metric{border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg);padding:14px 16px;cursor:pointer}
.lph-metric:hover{border-color:var(--gray-500,#999)}
.lph-metric-label{font-size:12px;color:var(--text-muted)}
.lph-metric-value{font-size:26px;font-weight:600;line-height:1.3}
.lph-metric-value.warn{color:var(--red-600,#c0392b)}
.lph-action{display:flex;align-items:center;gap:8px;border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg);padding:12px 14px;cursor:pointer;font-weight:500}
.lph-action:hover{background:var(--control-bg)}
.lph-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:12px}
.lph-card{border:1px solid var(--border-color);border-radius:8px;background:var(--card-bg);padding:14px 16px;min-width:0}
.lph-card-title{font-weight:600;margin-bottom:8px}
.lph-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-color)}
.lph-row:last-child{border-bottom:0}
.lph-row-main{flex:1;min-width:0}
.lph-row-sub{font-size:12px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lph-empty{color:var(--text-muted);padding:10px 0}
</style>
<div class="lph">
  <div class="lph-status"><span class="lph-dot"></span><span class="lph-status-text">${__('Checking Zebra Browser Print...')}</span>
    <button type="button" class="btn btn-xs btn-default lph-test" style="display:none">${__('Test Print')}</button>
    <button type="button" class="btn btn-xs btn-default lph-recheck">${__('Check Again')}</button></div>
  <div class="lph-grid lph-metrics"></div>
  <div class="lph-grid lph-actions"></div>
  <div class="lph-two">
    <div class="lph-card"><div class="lph-card-title">${__('Unfinished print jobs')}</div><div class="lph-attention"></div></div>
    <div class="lph-card"><div class="lph-card-title">${__('Labels printed, last 14 days')}</div><div class="lph-chart"></div></div>
  </div>
  <div class="lph-card"><div class="lph-card-title">${__('Recent print jobs')}</div><div class="lph-recent"></div></div>
</div>`);

    let data = null;

    const STATUS_COLOR = { Completed: 'green', Printing: 'blue', Queued: 'orange', Paused: 'red', Failed: 'red', Cancelled: 'gray' };
    const pill = status => `<span class="indicator-pill ${STATUS_COLOR[status] || 'gray'}">${esc(__(status))}</span>`;
    const job_link = name => `<a href="${frappe.utils.get_form_link('Label Print Job', name)}">${esc(name)}</a>`;

    function render_metrics() {
        const items = [
            { label: __('Printed today'), value: data.printed_today, route: () => frappe.set_route('List', 'Label Print Log', { printed_on: ['>=', frappe.datetime.get_today()] }) },
            { label: __('Pending labels'), value: data.pending_labels, route: () => frappe.set_route('List', 'Label Print Job', { status: ['in', ['Queued', 'Printing', 'Paused']] }) },
            { label: __('Unfinished jobs'), value: data.unfinished_jobs, warn: data.unfinished_jobs > 0, route: () => frappe.set_route('List', 'Label Print Job', { status: ['in', ['Queued', 'Printing', 'Paused']] }) },
            { label: __('Active templates'), value: data.active_templates, route: () => frappe.set_route('List', 'Label Template', { status: 'Active' }) },
        ];
        const $m = $root.find('.lph-metrics').empty();
        items.forEach(it => {
            $(`<div class="lph-metric"><div class="lph-metric-label">${esc(it.label)}</div><div class="lph-metric-value${it.warn ? ' warn' : ''}">${esc(cint(it.value))}</div></div>`)
                .on('click', it.route).appendTo($m);
        });
    }

    function render_actions() {
        const items = [
            { label: __('Print labels'), icon: 'printer', run: () => go('print-label') },
            data.can_manage && { label: __('New label from starter'), icon: 'add', run: () => label_printing.new_from_starter() },
            { label: __('Templates'), icon: 'file', run: () => frappe.set_route('List', 'Label Template') },
            { label: __('Printers'), icon: 'setting-gear', run: () => frappe.set_route('List', 'Manage Printer') },
            { label: __('Print log'), icon: 'list', run: () => frappe.set_route('List', 'Label Print Log') },
            data.can_manage && { label: __('Printer rules'), icon: 'branch', run: () => frappe.set_route('List', 'Label Printer Rule') },
        ].filter(Boolean);
        const $a = $root.find('.lph-actions').empty();
        items.forEach(it => $(`<div class="lph-action">${frappe.utils.icon(it.icon, 'sm')}<span>${esc(it.label)}</span></div>`).on('click', it.run).appendTo($a));
    }

    function job_sub(job) {
        return `${esc(job.source_doctype)} ${esc(job.source_name)} · ${__('{0} of {1} printed', [cint(job.printed), cint(job.total)])}${job.error ? ' · ' + esc(job.error) : ''}`;
    }

    function render_attention() {
        const $box = $root.find('.lph-attention').empty();
        if (!data.attention.length) return $box.append(`<div class="lph-empty">${__('All print jobs are finished.')}</div>`);
        data.attention.forEach(job => {
            const $row = $(`<div class="lph-row"><div class="lph-row-main"><div>${job_link(job.name)} ${pill(job.status)}</div><div class="lph-row-sub" title="${esc(job.error || '')}">${job_sub(job)}</div></div>
                <button type="button" class="btn btn-xs btn-default">${__('Resume')}</button></div>`);
            $row.find('button').on('click', async function () {
                $(this).prop('disabled', true);
                await label_printing.execute_job_by_name(job.name);
                load();
            });
            $box.append($row);
        });
        if (data.unfinished_jobs > data.attention.length) {
            $box.append(`<div class="lph-empty"><a class="lph-all-open">${__('View all {0} unfinished jobs', [data.unfinished_jobs])}</a></div>`);
            $box.find('.lph-all-open').on('click', () => frappe.set_route('List', 'Label Print Job', { status: ['in', ['Queued', 'Printing', 'Paused']] }));
        }
    }

    function render_recent() {
        const $box = $root.find('.lph-recent').empty();
        if (!data.recent.length) {
            return $box.append(`<div class="lph-empty">${__('No labels printed yet.')} <a class="lph-go-print">${__('Print labels')}</a></div>`).find('.lph-go-print').on('click', () => go('print-label')).end();
        }
        data.recent.forEach(job => {
            $box.append(`<div class="lph-row"><div class="lph-row-main"><div>${job_link(job.name)}</div><div class="lph-row-sub">${esc(job.template)} · ${esc(job.source_doctype)} ${esc(job.source_name)} · ${frappe.datetime.comment_when(job.creation)}</div></div>
                <span class="text-muted" style="font-size:12px">${__('{0} label(s)', [cint(job.total)])}</span>${pill(job.status)}</div>`);
        });
    }

    function render_chart() {
        const $c = $root.find('.lph-chart').empty();
        const values = data.daily.values || [];
        if (!values.some(v => v > 0)) return $c.append(`<div class="lph-empty">${__('Nothing printed in the last 14 days.')}</div>`);
        try {
            new frappe.Chart($c.get(0), {
                type: 'bar', height: 190, colors: ['#378ADD'],
                data: { labels: data.daily.labels.map(d => frappe.datetime.str_to_user(d).slice(0, 5)), datasets: [{ name: __('Labels'), values }] },
                axisOptions: { xIsSeries: true, shortenYAxisNumbers: 1 },
                barOptions: { spaceRatio: 0.3 },
            });
        } catch (e) {
            console.error(e);
            $c.append(`<div class="lph-empty">${values.map((v, i) => `${esc(data.daily.labels[i])}: ${v}`).join('<br>')}</div>`);
        }
    }

    async function check_agent() {
        const $s = $root.find('.lph-status').removeClass('ok bad');
        const $t = $s.find('.lph-status-text');
        const printer = data && data.default_printer;
        $s.find('.lph-test').toggle(!!printer);
        if (!printer) {
            $t.text(__('No default printer is set up yet. Add one under Printers; PDF printing works without one.'));
            return;
        }
        const shown = printer.printer_name || printer.name;
        if (printer.connection_type === label_printing.SERVER_CONNECTION) {
            // A network printer is driven by the server; nothing to check in this browser.
            $s.addClass('ok');
            $t.text(__('Default printer: {0} (network, {1}:{2}) - printed by the server. Use Test Print to check it.', [shown, printer.ip_address || '?', cint(printer.port) || 9100]));
            return;
        }
        $t.text(__('Checking Zebra Browser Print for {0}...', [shown]));
        try {
            const device = await label_printing.browser_print.resolve_device(printer);
            $s.addClass('ok');
            $t.text(__('Default printer: {0} - connected through Zebra Browser Print on this computer.', [device.name || shown]));
        } catch (e) {
            $s.addClass('bad');
            $t.text(__('Default printer {0} is not reachable from this computer: {1} PDF printing still works.', [shown, e.message]));
        }
    }
    $root.find('.lph-recheck').on('click', check_agent);
    $root.find('.lph-test').on('click', () => data && data.default_printer && label_printing.test_print(data.default_printer));

    async function load() {
        try {
            data = await frappe.call({ method: 'label_printing.api.get_dashboard_data' }).then(r => r.message);
        } catch (e) {
            console.error(e);
            return;
        }
        if (!data) return;
        render_metrics(); render_actions(); render_attention(); render_chart(); render_recent();
        check_agent();
    }

    wrapper.lph_load = load;
};

frappe.pages['label-printing-home'].on_page_show = function (wrapper) {
    if (wrapper.lph_load) wrapper.lph_load();
};
