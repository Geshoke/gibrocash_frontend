import { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from 'react';
import * as XLSX from 'xlsx';
import { reportService, projectService } from '../services/api';
import { useTabRefresh } from '../hooks/useTabRefresh';
import './Reports.css';

// ── Formatting ────────────────────────────────────────────────
const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' }).format(amount || 0);
const formatInt = (n) => new Intl.NumberFormat('en-KE').format(n || 0);
const formatPct = (n) => (n === null || n === undefined ? '—' : `${n.toFixed(1)}%`);
const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
// Axis ticks: in full under 10,000, compact past it
const formatTick = (n, max) => {
  if (n === 0) return '0';
  if (max < 10000) return formatInt(n);
  if (Math.abs(n) >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  return `${+(n / 1e3).toFixed(1)}K`;
};
const plural = (n, word) => `${formatInt(n)} ${word}${n === 1 ? '' : 's'}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym, withYear = true) => {
  const [y, m] = ym.split('-');
  return withYear ? `${MONTHS[Number(m) - 1]} ${y.slice(2)}` : MONTHS[Number(m) - 1];
};

// ── Date range presets (East Africa Time) ─────────────────────
const todayEAT = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
const ymd = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

const PRESETS = [
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'last_3_months', label: 'Last 3 months' },
  { id: 'this_year', label: 'This year' },
  { id: 'last_year', label: 'Last year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom range' },
];

const presetRange = (id) => {
  const today = todayEAT();
  const [y, m] = today.split('-').map(Number);
  switch (id) {
    case 'this_month': return { from: ymd(y, m - 1, 1), to: today };
    case 'last_month': return { from: ymd(y, m - 2, 1), to: ymd(y, m - 1, 0) };
    case 'last_3_months': return { from: ymd(y, m - 3, 1), to: today };
    case 'this_year': return { from: `${y}-01-01`, to: today };
    case 'last_year': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    default: return { from: '', to: '' };
  }
};

const rangeLabel = (from, to) => {
  if (!from && !to) return 'All time';
  if (from && !to) return `Since ${formatDate(from)}`;
  if (!from && to) return `Up to ${formatDate(to)}`;
  return `${formatDate(from)} – ${formatDate(to)}`;
};

// ── Export ────────────────────────────────────────────────────
// Columns drive the on-screen table and the exported file alike, so they always match.
const exportValue = (col, row) => {
  const v = col.value ? col.value(row) : row[col.key];
  if (v === null || v === undefined) return '';
  if (col.type === 'date') return v ? formatDate(v) : '';
  return v;
};
const toSheetRows = (columns, rows) =>
  rows.map(r => Object.fromEntries(columns.map(c => [c.exportLabel || c.label, exportValue(c, r)])));

const fileStem = (report, from, to) =>
  `gibrocash-${report}-${from || 'start'}-to-${to || todayEAT()}`;

const downloadCsv = (filename, columns, rows) => {
  const sheet = XLSX.utils.json_to_sheet(toSheetRows(columns, rows));
  const csv = XLSX.utils.sheet_to_csv(sheet);
  // BOM so Excel opens the file as UTF-8
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

// sections: [{ name, columns, rows }] — one sheet each
const downloadExcel = (filename, sections) => {
  const wb = XLSX.utils.book_new();
  for (const s of sections) {
    const sheet = XLSX.utils.json_to_sheet(toSheetRows(s.columns, s.rows));
    sheet['!cols'] = s.columns.map(c => ({ wch: Math.max(12, (c.exportLabel || c.label).length + 2, c.type === 'text' ? 28 : 0) }));
    XLSX.utils.book_append_sheet(wb, sheet, s.name.slice(0, 31));
  }
  XLSX.writeFile(wb, `${filename}.xlsx`);
};

// ── Shared pieces ─────────────────────────────────────────────
const useWidth = () => {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
};

const StatTile = ({ label, value, sub, tone }) => (
  <div className={`rp-tile${tone ? ` ${tone}` : ''}`}>
    <span className="rp-tile-label">{label}</span>
    <strong className="rp-tile-value">{value}</strong>
    {sub && <span className="rp-tile-sub">{sub}</span>}
  </div>
);

const Card = ({ title, subtitle, onCsv, children, className }) => (
  <section className={`rp-card${className ? ` ${className}` : ''}`}>
    <header className="rp-card-head">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {onCsv && <button type="button" className="rp-link-btn" onClick={onCsv}>Download CSV</button>}
    </header>
    {children}
  </section>
);

const cellText = (col, row) => {
  if (col.render) return col.render(row);
  const v = col.value ? col.value(row) : row[col.key];
  switch (col.type) {
    case 'money': return formatCurrency(v);
    case 'int': return formatInt(v);
    case 'pct': return formatPct(v);
    case 'date': return formatDate(v);
    default: return v ?? '—';
  }
};

const isNumeric = (col) => ['money', 'int', 'pct'].includes(col.type);

const ReportTable = ({ columns, rows, totals, empty = 'Nothing in this period.', rowClass }) => {
  if (!rows.length) return <p className="rp-empty">{empty}</p>;
  return (
    <div className="rp-table-wrap">
      <table className="rp-table">
        <thead>
          <tr>
            {columns.map(c => <th key={c.key} className={isNumeric(c) ? 'num' : undefined}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id || r.project_id || r.user_id || r.month || i} className={rowClass?.(r)}>
              {columns.map(c => (
                <td key={c.key} className={`${isNumeric(c) ? 'num' : ''}${c.className ? ` ${c.className(r)}` : ''}`}>
                  {cellText(c, r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {totals && (
          <tfoot>
            <tr>
              {columns.map((c, i) => (
                <td key={c.key} className={`${isNumeric(c) ? 'num' : ''}${c.className && totals[c.key] !== undefined ? ` ${c.className(totals)}` : ''}`}>
                  {i === 0 ? 'Total' : totals[c.key] === undefined ? '' : cellText({ ...c, render: undefined, value: undefined }, totals)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
};

// ── Charts ────────────────────────────────────────────────────
// Monthly columns, one series. Hover any month for its total.
const MonthlyColumns = ({ data }) => {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const height = 240;
  const pad = { top: 22, right: 8, bottom: 26, left: 52 };
  const innerW = Math.max(0, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;

  const max = Math.max(0, ...data.map(d => d.total));
  const { ticks, top } = useMemo(() => {
    if (max <= 0) return { ticks: [0], top: 1 };
    const raw = max / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => s >= raw);
    const t = [];
    for (let v = 0; v <= max + step * 0.001; v += step) t.push(v);
    if (t[t.length - 1] < max) t.push(t[t.length - 1] + step);
    return { ticks: t, top: t[t.length - 1] };
  }, [max]);

  const band = data.length ? innerW / data.length : 0;
  const barW = Math.min(24, Math.max(2, band * 0.6));
  const y = (v) => pad.top + innerH - (v / top) * innerH;
  // Show every nth month label so they never collide (~44px each)
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(innerW / 44))));
  const maxIndex = data.findIndex(d => d.total === max && max > 0);

  const columnPath = (x, top0, w) => {
    const h = pad.top + innerH - top0;
    const r = Math.min(4, w / 2, h);
    const b = pad.top + innerH;
    return `M${x},${b} V${top0 + r} Q${x},${top0} ${x + r},${top0} H${x + w - r} Q${x + w},${top0} ${x + w},${top0 + r} V${b} Z`;
  };

  return (
    <div className="rp-chart" ref={ref} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Spending per month">
          {ticks.map(t => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'rp-axis' : 'rp-grid'} />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="rp-tick">{formatTick(t, top)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.left + band * i + band / 2;
            const showYear = i === 0 || d.month.endsWith('-01');
            return (
              <g key={d.month}>
                {d.total > 0 && (
                  <path d={columnPath(cx - barW / 2, y(d.total), barW)}
                    className={`rp-col${hover !== null && hover !== i ? ' dim' : ''}`} />
                )}
                {i === maxIndex && (
                  <text x={cx} y={y(d.total) - 6} textAnchor="middle" className="rp-col-label">{formatTick(d.total, 10000)}</text>
                )}
                {i % every === 0 && (
                  <text x={cx} y={height - 8} textAnchor="middle" className="rp-tick">{monthLabel(d.month, showYear)}</text>
                )}
                <rect x={pad.left + band * i} y={pad.top} width={band} height={innerH} fill="transparent"
                  onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && data[hover] && (
        <div className="rp-tooltip" style={{
          left: Math.min(Math.max(pad.left + band * hover + band / 2, 80), width - 80),
          top: Math.max(4, y(data[hover].total) - 64),
        }}>
          <strong>{monthLabel(data[hover].month)}</strong>
          <span>{formatCurrency(data[hover].total)}</span>
          <span className="muted">{plural(data[hover].count, 'transaction')}</span>
        </div>
      )}
    </div>
  );
};

// Ranked horizontal bars: name · bar · amount. Share of the total and the count are in the tooltip.
const BarList = ({ rows, total, limit = 10, nameOf = (r) => r.name }) => {
  const [showAll, setShowAll] = useState(false);
  if (!rows.length) return <p className="rp-empty">Nothing in this period.</p>;
  const max = Math.max(...rows.map(r => r.total), 0) || 1;
  const visible = showAll ? rows : rows.slice(0, limit);
  return (
    <div className="rp-barlist">
      {visible.map((r, i) => (
        <div className="rp-barlist-row" key={r.id ?? r.project_id ?? r.user_id ?? i}
          title={`${nameOf(r)}: ${formatCurrency(r.total)} · ${plural(r.count, 'transaction')}${total ? ` · ${((r.total / total) * 100).toFixed(1)}% of spending` : ''}`}>
          <span className="rp-barlist-name">{nameOf(r)}</span>
          <span className="rp-barlist-track">
            <span className="rp-barlist-bar" style={{ width: `${Math.max(0.5, (r.total / max) * 100)}%` }} />
          </span>
          <span className="rp-barlist-value">{formatCurrency(r.total)}</span>
        </div>
      ))}
      {rows.length > limit && (
        <button type="button" className="rp-link-btn" onClick={() => setShowAll(s => !s)}>
          {showAll ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
};

// Received vs net cost per project, two bars per row from one baseline.
const PairedBars = ({ rows, limit = 12 }) => {
  const [hover, setHover] = useState(null);
  const visible = rows.slice(0, limit);
  if (!visible.length) return <p className="rp-empty">No project activity in this period.</p>;
  const max = Math.max(...visible.flatMap(r => [r.received, Math.max(0, r.net_cost)]), 0) || 1;
  return (
    <div className="rp-paired">
      <div className="rp-legend">
        <span><i className="rp-key s1" />Received from client</span>
        <span><i className="rp-key s2" />Net cost</span>
      </div>
      {visible.map(r => (
        <div className={`rp-paired-row${hover && hover !== r.project_id ? ' dim' : ''}`} key={r.project_id}
          onMouseEnter={() => setHover(r.project_id)} onMouseLeave={() => setHover(null)}>
          <span className="rp-paired-name">{r.name}</span>
          <span className="rp-paired-bars">
            <span className="rp-paired-bar s1" style={{ width: `${(r.received / max) * 100}%` }} />
            <span className="rp-paired-bar s2" style={{ width: `${(Math.max(0, r.net_cost) / max) * 100}%` }} />
          </span>
          <span className={`rp-paired-margin ${r.margin < 0 ? 'neg' : ''}`}>
            {r.margin < 0 ? '▼ ' : ''}{formatCurrency(r.margin)}
          </span>
          {hover === r.project_id && (
            <div className="rp-tooltip rp-tooltip-row">
              <strong>{r.name}</strong>
              <span><i className="rp-key s1" />Received {formatCurrency(r.received)}</span>
              <span><i className="rp-key s2" />Net cost {formatCurrency(r.net_cost)}</span>
              <span>Margin {formatCurrency(r.margin)}{r.margin_pct !== null ? ` (${formatPct(r.margin_pct)})` : ''}</span>
            </div>
          )}
        </div>
      ))}
      {rows.length > limit && <p className="rp-note">Top {limit} projects shown — every project is in the table below.</p>}
      <p className="rp-note">The figure on the right is the margin: received − net cost.</p>
    </div>
  );
};

// ── Spending report ───────────────────────────────────────────
const SPEND_COLS = {
  category: [
    { key: 'name', label: 'Category', type: 'text' },
    { key: 'count', label: 'Transactions', type: 'int' },
    { key: 'total', label: 'Amount (KES)', type: 'money' },
  ],
  project: [
    { key: 'name', label: 'Project', type: 'text' },
    { key: 'count', label: 'Transactions', type: 'int' },
    { key: 'total', label: 'Amount (KES)', type: 'money' },
  ],
  imprest: [
    { key: 'name', label: 'Imprest', type: 'text' },
    { key: 'project_name', label: 'Project', type: 'text', value: r => r.project_name || 'No project' },
    { key: 'count', label: 'Transactions', type: 'int' },
    { key: 'total', label: 'Amount (KES)', type: 'money' },
  ],
  user: [
    { key: 'name', label: 'Recorded by', type: 'text' },
    { key: 'count', label: 'Transactions', type: 'int' },
    { key: 'total', label: 'Amount (KES)', type: 'money' },
  ],
  month: [
    { key: 'month', label: 'Month', type: 'text', value: r => monthLabel(r.month), exportLabel: 'Month' },
    { key: 'count', label: 'Transactions', type: 'int' },
    { key: 'total', label: 'Amount (KES)', type: 'money' },
  ],
};

const spendingSections = (d) => [
  { name: 'By month', columns: SPEND_COLS.month, rows: d.by_month },
  { name: 'By category', columns: SPEND_COLS.category, rows: d.by_category },
  { name: 'By project', columns: SPEND_COLS.project, rows: d.by_project },
  { name: 'By imprest', columns: SPEND_COLS.imprest, rows: d.by_imprest },
  { name: 'By person', columns: SPEND_COLS.user, rows: d.by_user },
];

const SpendingReport = ({ data, csv }) => {
  const monthsWithSpend = data.by_month.filter(m => m.total > 0).length;
  const topCategory = data.by_category[0];
  const totalsRow = { count: data.count, total: data.total };
  return (
    <>
      <div className="rp-tiles">
        <StatTile label="Total spent" value={formatCurrency(data.total)} sub={plural(data.count, 'transaction')} />
        <StatTile label="Average per month" value={formatCurrency(data.by_month.length ? data.total / data.by_month.length : 0)}
          sub={`over ${plural(data.by_month.length, 'month')}`} />
        <StatTile label="Average transaction" value={formatCurrency(data.count ? data.total / data.count : 0)} />
        <StatTile label="Largest category" value={topCategory ? topCategory.name : '—'}
          sub={topCategory ? formatCurrency(topCategory.total) : undefined} />
      </div>

      <Card title="Spending per month" subtitle={monthsWithSpend ? 'Hover a month for its total' : undefined}
        onCsv={() => csv('spending-by-month', SPEND_COLS.month, data.by_month)}>
        {data.by_month.length ? <MonthlyColumns data={data.by_month} /> : <p className="rp-empty">Nothing in this period.</p>}
      </Card>

      <div className="rp-grid-2">
        <Card title="By category" onCsv={() => csv('spending-by-category', SPEND_COLS.category, data.by_category)}>
          <BarList rows={data.by_category} total={data.total} />
          {data.multi_category.count > 0 && (
            <p className="rp-note">
              {formatInt(data.multi_category.count)} transaction{data.multi_category.count === 1 ? '' : 's'} ({formatCurrency(data.multi_category.total)})
              {' '}carry more than one category and count in full under each, so these add up to more than the total.
            </p>
          )}
        </Card>
        <Card title="By project" onCsv={() => csv('spending-by-project', SPEND_COLS.project, data.by_project)}>
          <BarList rows={data.by_project} total={data.total} />
        </Card>
      </div>

      <div className="rp-grid-2">
        <Card title="By imprest" onCsv={() => csv('spending-by-imprest', SPEND_COLS.imprest, data.by_imprest)}>
          <ReportTable columns={SPEND_COLS.imprest} rows={data.by_imprest} totals={totalsRow} />
        </Card>
        <Card title="By person" subtitle="Who recorded the transactions" onCsv={() => csv('spending-by-person', SPEND_COLS.user, data.by_user)}>
          <ReportTable columns={SPEND_COLS.user} rows={data.by_user} totals={totalsRow} />
        </Card>
      </div>
    </>
  );
};

// ── Project P&L report ────────────────────────────────────────
const STATUS_LABELS = { active: 'Active', completed: 'Completed', 'on-hold': 'On hold' };
const negClass = (field) => (r) => (r[field] < 0 ? 'neg' : '');

const PNL_COLS = [
  { key: 'name', label: 'Project', type: 'text', value: r => r.deleted ? `${r.name} (deleted)` : r.name },
  { key: 'status', label: 'Status', type: 'text', value: r => STATUS_LABELS[r.status] || r.status || '' },
  { key: 'received', label: 'Received', type: 'money' },
  { key: 'spent', label: 'Spent', type: 'money' },
  { key: 'to_store', label: 'Moved to store', type: 'money', exportLabel: 'Moved to store (deducted)' },
  { key: 'from_store', label: 'Issued from store', type: 'money', exportLabel: 'Issued from store (added)' },
  { key: 'net_cost', label: 'Net cost', type: 'money' },
  { key: 'margin', label: 'Margin', type: 'money', className: negClass('margin') },
  { key: 'margin_pct', label: 'Margin %', type: 'pct', className: negClass('margin_pct') },
];

const ProjectPnlReport = ({ data, csv }) => {
  const [showIdle, setShowIdle] = useState(false);
  const rows = showIdle ? data.projects : data.projects.filter(p => p.has_activity);
  const idleCount = data.projects.length - data.projects.filter(p => p.has_activity).length;
  const t = data.totals;
  const losing = data.projects.filter(p => p.margin < 0).length;
  return (
    <>
      <div className="rp-tiles">
        <StatTile label="Received from clients" value={formatCurrency(t.received)} />
        <StatTile label="Net project cost" value={formatCurrency(t.net_cost)}
          sub={`${formatCurrency(t.spent)} spent − ${formatCurrency(t.to_store)} moved to store + ${formatCurrency(t.from_store)} issued from store`} />
        <StatTile label="Margin" value={formatCurrency(t.margin)} tone={t.margin < 0 ? 'neg' : undefined}
          sub={t.margin_pct !== null ? `${formatPct(t.margin_pct)} of received` : 'No client payments in this period'} />
        <StatTile label="Spending not on a project" value={formatCurrency(data.unassigned.net_cost)}
          sub={`${plural(data.unassigned.transaction_count, 'transaction')} · not in the figures above`} />
      </div>

      <Card title="Received vs net cost" subtitle={losing ? `${losing} project${losing === 1 ? '' : 's'} cost more than was received` : undefined}>
        <PairedBars rows={data.projects.filter(p => p.has_activity)} />
      </Card>

      <Card title="Project profit & loss"
        subtitle="Net cost = spent − moved to store + issued from store, the same as the store card on each project"
        onCsv={() => csv('project-pnl', PNL_COLS, rows)}>
        {idleCount > 0 && (
          <label className="rp-check">
            <input type="checkbox" checked={showIdle} onChange={e => setShowIdle(e.target.checked)} />
            Show {idleCount} project{idleCount === 1 ? '' : 's'} with no activity in this period
          </label>
        )}
        <ReportTable columns={PNL_COLS} rows={rows} totals={t} empty="No project activity in this period." />
      </Card>
    </>
  );
};

// ── Imprest status report ─────────────────────────────────────
const UsedMeter = ({ pct }) => {
  if (pct === null) return <span className="rp-muted">—</span>;
  const over = pct > 100;
  return (
    <span className="rp-meter" title={`${pct.toFixed(1)}% of the allocation used`}>
      <span className="rp-meter-track">
        <span className={`rp-meter-fill${over ? ' over' : ''}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className="rp-meter-text">{over ? '⚠ ' : ''}{Math.round(pct)}%</span>
    </span>
  );
};

const IMPREST_COLS = [
  {
    key: 'name', label: 'Imprest', type: 'text',
    render: r => (
      <div className="rp-cell-stack">
        <span className="rp-cell-main">{r.name}{r.closed && <span className="rp-tag">Closed</span>}</span>
        <span className="rp-cell-sub">{r.project_name || 'No project'}{r.assignees.length ? ` · ${r.assignees.map(a => a.name).join(', ')}` : ''}</span>
      </div>
    ),
  },
  { key: 'project_name', label: 'Project', type: 'text', value: r => r.project_name || 'No project', exportOnly: true },
  { key: 'assignees', label: 'Assigned to', type: 'text', value: r => r.assignees.map(a => a.name).join(', '), exportOnly: true },
  { key: 'source', label: 'Source', type: 'text', exportOnly: true },
  { key: 'closed', label: 'Closed', type: 'text', value: r => (r.closed ? 'Yes' : 'No'), exportOnly: true },
  { key: 'allocated', label: 'Allocated', type: 'money' },
  { key: 'spent', label: 'Spent', type: 'money' },
  { key: 'balance', label: 'Balance', type: 'money', className: negClass('balance') },
  { key: 'used_pct', label: 'Used', type: 'pct', render: r => <UsedMeter pct={r.used_pct} />, exportLabel: 'Used %' },
  { key: 'period_spent', label: 'Spent in period', type: 'money' },
  {
    key: 'missing_receipts', label: 'No receipt', type: 'int', exportLabel: 'Transactions without receipt',
    render: r => (r.missing_receipts ? <span className="rp-flag">{formatInt(r.missing_receipts)}</span> : <span className="rp-muted">0</span>),
  },
  { key: 'last_transaction_at', label: 'Last transaction', type: 'date' },
];
const IMPREST_SCREEN_COLS = IMPREST_COLS.filter(c => !c.exportOnly);

const PERSON_COLS = [
  { key: 'name', label: 'Person', type: 'text' },
  { key: 'imprest_count', label: 'Imprests', type: 'int' },
  { key: 'allocated', label: 'Allocated', type: 'money' },
  { key: 'spent', label: 'Spent', type: 'money' },
  { key: 'balance', label: 'Balance', type: 'money', className: negClass('balance') },
  { key: 'period_spent', label: 'Spent in period', type: 'money' },
  {
    key: 'missing_receipts', label: 'No receipt', type: 'int', exportLabel: 'Transactions without receipt',
    render: r => (r.missing_receipts ? <span className="rp-flag">{formatInt(r.missing_receipts)}</span> : <span className="rp-muted">0</span>),
  },
];

const IMPREST_FILTERS = [
  { id: 'open', label: 'Open' },
  { id: 'all', label: 'All' },
  { id: 'overspent', label: 'Overspent' },
  { id: 'missing', label: 'Missing receipts' },
  { id: 'active', label: 'Active in period' },
];

const filterImprests = (rows, filter, search) => {
  const q = search.trim().toLowerCase();
  return rows.filter(r => {
    if (filter === 'open' && r.closed) return false;
    if (filter === 'overspent' && r.balance >= 0) return false;
    if (filter === 'missing' && !r.missing_receipts) return false;
    if (filter === 'active' && !r.period_count) return false;
    if (!q) return true;
    return [r.name, r.project_name, ...r.assignees.map(a => a.name)].some(s => (s || '').toLowerCase().includes(q));
  });
};

const ImprestStatusReport = ({ data, csv, filter, setFilter, search, setSearch }) => {
  const rows = useMemo(() => filterImprests(data.imprests, filter, search), [data, filter, search]);
  const sum = (f) => rows.reduce((s, r) => s + r[f], 0);
  const totalsRow = {
    allocated: sum('allocated'), spent: sum('spent'), balance: sum('balance'),
    period_spent: sum('period_spent'), missing_receipts: sum('missing_receipts'),
  };
  const t = data.totals;
  return (
    <>
      <div className="rp-tiles rp-tiles-5">
        <StatTile label="Allocated" value={formatCurrency(t.allocated)} sub={plural(t.imprest_count, 'imprest')} />
        <StatTile label="Spent" value={formatCurrency(t.spent)} sub="all time" />
        <StatTile label="Balance held" value={formatCurrency(t.balance)} tone={t.balance < 0 ? 'neg' : undefined} />
        <StatTile label="Spent in period" value={formatCurrency(t.period_spent)} />
        <StatTile label="Needs attention" value={`${formatInt(t.missing_receipts)} without receipt`}
          sub={`${formatInt(t.overspent_count)} imprest${t.overspent_count === 1 ? '' : 's'} overspent`}
          tone={t.missing_receipts || t.overspent_count ? 'warn' : undefined} />
      </div>

      <Card title="Imprests"
        subtitle="Allocated, spent and balance are as of now; “Spent in period” follows the date range"
        onCsv={() => csv('imprest-status', IMPREST_COLS, rows)}>
        <div className="rp-filter-row">
          <div className="rp-chips" role="group" aria-label="Show imprests">
            {IMPREST_FILTERS.map(f => (
              <button type="button" key={f.id} className={`rp-chip${filter === f.id ? ' active' : ''}`}
                onClick={() => setFilter(f.id)}>{f.label}</button>
            ))}
          </div>
          <input type="search" className="rp-search" placeholder="Search imprest, project or person"
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <ReportTable columns={IMPREST_SCREEN_COLS} rows={rows} totals={rows.length ? totalsRow : null}
          empty="No imprests match." rowClass={r => (r.balance < 0 ? 'rp-row-over' : undefined)} />
      </Card>

      <Card title="By person"
        subtitle="An imprest shared by several people counts in full for each of them"
        onCsv={() => csv('imprest-status-by-person', PERSON_COLS, data.by_user)}>
        <ReportTable columns={PERSON_COLS} rows={data.by_user} empty="No imprests are assigned to anyone." />
      </Card>
    </>
  );
};

// ── Page ──────────────────────────────────────────────────────
const REPORTS = [
  { id: 'spending', label: 'Spending', load: (p) => reportService.getSpending(p) },
  { id: 'pnl', label: 'Project P&L', load: (p) => reportService.getProjectPnl(p) },
  { id: 'imprests', label: 'Imprest status', load: (p) => reportService.getImprestStatus(p) },
];

const Reports = () => {
  const [report, setReport] = useState('spending');
  const [preset, setPreset] = useState('this_year');
  const [range, setRange] = useState(() => presetRange('this_year'));
  const [projectFilter, setProjectFilter] = useState('');
  const [projects, setProjects] = useState([]);
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imprestFilter, setImprestFilter] = useState('open');
  const [imprestSearch, setImprestSearch] = useState('');
  const requestId = useRef(0);

  const customInvalid = preset === 'custom' && range.from && range.to && range.from > range.to;

  const params = useMemo(() => {
    const p = {};
    if (range.from) p.from = range.from;
    if (range.to) p.to = range.to;
    if (report === 'spending' && projectFilter) p.project_id = projectFilter;
    return p;
  }, [range, report, projectFilter]);

  const load = useCallback(async (silent = false) => {
    if (customInvalid) return;
    const id = ++requestId.current;
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await REPORTS.find(r => r.id === report).load(params);
      if (id === requestId.current) setData(prev => ({ ...prev, [report]: res.data }));
    } catch (err) {
      console.error(err);
      if (id === requestId.current) setError(err.response?.data?.message || 'Couldn’t load the report. Please try again.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [report, params, customInvalid]);

  useEffect(() => { load(); }, [load]);
  useTabRefresh('/reports', () => load(true));

  useEffect(() => {
    projectService.getAll()
      .then(res => setProjects(res.data.projects || []))
      .catch(err => console.error(err));
  }, []);

  const choosePreset = (id) => {
    setPreset(id);
    if (id !== 'custom') setRange(presetRange(id));
  };

  const current = data[report];
  // Data for a different range/filter is still on screen while the new one loads
  const stale = loading && !!current;

  const csv = (name, columns, rows) =>
    downloadCsv(fileStem(name, range.from, range.to), columns, rows);

  const exportExcel = () => {
    if (!current) return;
    const stem = fileStem(report === 'pnl' ? 'project-pnl' : report === 'imprests' ? 'imprest-status' : 'spending', range.from, range.to);
    if (report === 'spending') downloadExcel(stem, spendingSections(current));
    if (report === 'pnl') downloadExcel(stem, [{ name: 'Project P&L', columns: PNL_COLS, rows: current.projects }]);
    if (report === 'imprests') {
      downloadExcel(stem, [
        { name: 'Imprests', columns: IMPREST_COLS, rows: filterImprests(current.imprests, imprestFilter, imprestSearch) },
        { name: 'By person', columns: PERSON_COLS, rows: current.by_user },
      ]);
    }
  };

  const projectName = projectFilter === 'none' ? 'Imprests with no project'
    : projects.find(p => String(p.id) === String(projectFilter))?.name;

  return (
    <div className="reports-page">
      <div className="rp-header">
        <div>
          <h1>Reports</h1>
          <p>{rangeLabel(range.from, range.to)}{report === 'spending' && projectName ? ` · ${projectName}` : ''}</p>
        </div>
        <button type="button" className="rp-btn-primary" onClick={exportExcel} disabled={!current || loading}>
          Export to Excel
        </button>
      </div>

      <div className="rp-controls">
        <div className="rp-segmented" role="tablist" aria-label="Report">
          {REPORTS.map(r => (
            <button type="button" role="tab" key={r.id} aria-selected={report === r.id}
              className={report === r.id ? 'active' : ''} onClick={() => setReport(r.id)}>
              {r.label}
            </button>
          ))}
        </div>

        <div className="rp-filters">
          <label className="rp-field">
            <span>Period</span>
            <select value={preset} onChange={e => choosePreset(e.target.value)}>
              {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          {preset === 'custom' && (
            <>
              <label className="rp-field">
                <span>From</span>
                <input type="date" value={range.from} max={range.to || todayEAT()}
                  onChange={e => setRange(r => ({ ...r, from: e.target.value }))} />
              </label>
              <label className="rp-field">
                <span>To</span>
                <input type="date" value={range.to} min={range.from || undefined}
                  onChange={e => setRange(r => ({ ...r, to: e.target.value }))} />
              </label>
            </>
          )}
          {report === 'spending' && (
            <label className="rp-field">
              <span>Project</span>
              <select value={projectFilter} onChange={e => setProjectFilter(e.target.value)}>
                <option value="">All projects</option>
                <option value="none">No project</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>

      {customInvalid && <div className="error-banner">“From” must be on or before “To”.</div>}
      {error && <div className="error-banner">{error}</div>}

      <div className={`rp-body${stale ? ' stale' : ''}`} aria-busy={loading}>
        {!current && loading && (
          <div className="loading-container">
            <div className="spinner"></div>
            <p>Loading report…</p>
          </div>
        )}
        {current && report === 'spending' && <SpendingReport data={current} csv={csv} />}
        {current && report === 'pnl' && <ProjectPnlReport data={current} csv={csv} />}
        {current && report === 'imprests' && (
          <ImprestStatusReport data={current} csv={csv}
            filter={imprestFilter} setFilter={setImprestFilter}
            search={imprestSearch} setSearch={setImprestSearch} />
        )}
      </div>
    </div>
  );
};

export default Reports;
