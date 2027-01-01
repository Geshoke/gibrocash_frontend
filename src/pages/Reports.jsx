import { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from 'react';
import * as XLSX from 'xlsx';
import { pdf } from '@react-pdf/renderer';
import { reportService, projectService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTabRefresh } from '../hooks/useTabRefresh';
import TransactionsReportPDF from '../components/TransactionsReportPDF';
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
// "1 Jan – 3 Jul 2026"; years shown on both ends only when they differ
const formatSpan = (first, last) => {
  if (!first || !last) return null;
  const a = new Date(first);
  const b = new Date(last);
  const full = { day: 'numeric', month: 'short', year: 'numeric' };
  if (a.toDateString() === b.toDateString()) return a.toLocaleDateString('en-KE', full);
  const sameYear = a.getFullYear() === b.getFullYear();
  return `${a.toLocaleDateString('en-KE', sameYear ? { day: 'numeric', month: 'short' } : full)} – ${b.toLocaleDateString('en-KE', full)}`;
};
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

// The transactions report is read a day at a time
const TXN_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'day', label: 'Pick a day' },
  { id: 'last_7_days', label: 'Last 7 days' },
  ...PRESETS,
];

const presetRange = (id) => {
  const today = todayEAT();
  const [y, m, d] = today.split('-').map(Number);
  switch (id) {
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: ymd(y, m - 1, d - 1), to: ymd(y, m - 1, d - 1) };
    case 'last_7_days': return { from: ymd(y, m - 1, d - 6), to: today };
    case 'this_month': return { from: ymd(y, m - 1, 1), to: today };
    case 'last_month': return { from: ymd(y, m - 2, 1), to: ymd(y, m - 1, 0) };
    case 'last_3_months': return { from: ymd(y, m - 3, 1), to: today };
    case 'this_year': return { from: `${y}-01-01`, to: today };
    case 'last_year': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    default: return { from: '', to: '' };
  }
};

// 'YYYY-MM-DD' → "Fri, 1 Jan 2027"
const dayLabel = (day, opts = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-KE', { ...opts, timeZone: 'UTC' });

const rangeLabel = (from, to) => {
  if (!from && !to) return 'All time';
  if (from && !to) return `Since ${formatDate(from)}`;
  if (!from && to) return `Up to ${formatDate(to)}`;
  if (from === to) return dayLabel(from);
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

const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

const csvBlob = (columns, rows) => {
  const sheet = XLSX.utils.json_to_sheet(toSheetRows(columns, rows));
  const csv = XLSX.utils.sheet_to_csv(sheet);
  // BOM so Excel opens the file as UTF-8
  return new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
};
const downloadCsv = (filename, columns, rows) => saveBlob(csvBlob(columns, rows), `${filename}.csv`);

// sections: [{ name, columns, rows }] — one sheet each
const workbook = (sections) => {
  const wb = XLSX.utils.book_new();
  for (const s of sections) {
    const sheet = XLSX.utils.json_to_sheet(toSheetRows(s.columns, s.rows));
    sheet['!cols'] = s.columns.map(c => ({ wch: Math.max(12, (c.exportLabel || c.label).length + 2, c.type === 'text' ? 28 : 0) }));
    XLSX.utils.book_append_sheet(wb, sheet, s.name.slice(0, 31));
  }
  return wb;
};
const downloadExcel = (filename, sections) => XLSX.writeFile(workbook(sections), `${filename}.xlsx`);
const excelBlob = (sections) => new Blob([XLSX.write(workbook(sections), { type: 'array', bookType: 'xlsx' })],
  { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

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

const ReportTable = ({ columns, rows, totals, empty = 'Nothing in this period.', rowClass, onRowClick, selectedKey, rowKey }) => {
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
            <tr key={r.id || r.project_id || r.user_id || r.month || i}
              className={[rowClass?.(r), onRowClick && 'rp-row-click', selectedKey && rowKey?.(r) === selectedKey && 'rp-row-selected'].filter(Boolean).join(' ') || undefined}
              {...(onRowClick ? {
                onClick: () => onRowClick(r),
                onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(r); } },
                tabIndex: 0,
              } : {})}>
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
const PairedBars = ({ rows, limit = 12, onSelect }) => {
  const [hover, setHover] = useState(null);
  const visible = rows.slice(0, limit);
  if (!visible.length) return <p className="rp-empty">None of these projects has money in or out yet.</p>;
  const max = Math.max(...visible.flatMap(r => [r.received, Math.max(0, r.net_cost)]), 0) || 1;
  return (
    <div className="rp-paired">
      <div className="rp-legend">
        <span><i className="rp-key s1" />Received from client</span>
        <span><i className="rp-key s2" />Net cost</span>
      </div>
      {visible.map(r => (
        <div className={`rp-paired-row${hover && hover !== r.project_id ? ' dim' : ''}${onSelect ? ' rp-row-click' : ''}`} key={r.project_id}
          onMouseEnter={() => setHover(r.project_id)} onMouseLeave={() => setHover(null)}
          onClick={onSelect ? () => onSelect(r) : undefined}>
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
      <p className="rp-note">The figure on the right is the margin: received − net cost. Click a project for its imprests.</p>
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
  { key: 'created_at', label: 'Created', type: 'date' },
  {
    key: 'activity', label: 'Transactions', type: 'text', exportLabel: 'Transactions from – to',
    value: r => formatSpan(r.first_transaction_at, r.last_transaction_at) || 'None yet',
    render: r => formatSpan(r.first_transaction_at, r.last_transaction_at) || <span className="rp-muted">None yet</span>,
  },
  { key: 'received', label: 'Received', type: 'money' },
  { key: 'spent', label: 'Spent', type: 'money' },
  { key: 'to_store', label: 'Moved to store', type: 'money', exportLabel: 'Moved to store (deducted)' },
  { key: 'from_store', label: 'Issued from store', type: 'money', exportLabel: 'Issued from store (added)' },
  { key: 'net_cost', label: 'Net cost', type: 'money' },
  { key: 'margin', label: 'Margin', type: 'money', className: negClass('margin') },
  { key: 'margin_pct', label: 'Margin %', type: 'pct', className: negClass('margin_pct') },
];

const PANEL_IMPREST_COLS = [
  { key: 'name', label: 'Imprest', type: 'text' },
  { key: 'assignees', label: 'Assigned to', type: 'text', value: r => r.assignees.map(a => a.name).join(', ') },
  { key: 'allocated', label: 'Allocated', type: 'money' },
  { key: 'spent', label: 'Spent', type: 'money' },
  { key: 'balance', label: 'Balance', type: 'money' },
  { key: 'transaction_count', label: 'Transactions', type: 'int' },
  { key: 'span', label: 'Transactions from – to', type: 'text', value: r => formatSpan(r.first_transaction_at, r.last_transaction_at) || '' },
  { key: 'missing_receipts', label: 'Without receipt', type: 'int' },
];
const PANEL_TXN_COLS = [
  { key: 'created_at', label: 'Date', type: 'date' },
  { key: 'imprest', label: 'Imprest', type: 'text' },
  { key: 'item', label: 'Item', type: 'text' },
  { key: 'quantity', label: 'Qty', type: 'int' },
  { key: 'unit_price', label: 'Unit price', type: 'money' },
  { key: 'vat_charged', label: 'VAT', type: 'money' },
  { key: 'price', label: 'Amount', type: 'money' },
  { key: 'recorded_by', label: 'Recorded by', type: 'text' },
  { key: 'mpesa_code', label: 'M-Pesa code', type: 'text' },
  { key: 'has_receipt', label: 'Receipt', type: 'text', value: r => (r.has_receipt ? 'Yes' : 'No') },
  { key: 'manual', label: 'Manual entry', type: 'text', value: r => (r.manual ? 'Yes' : 'No') },
];

const PanelImprest = ({ imprest, defaultOpen }) => {
  const [open, setOpen] = useState(defaultOpen);
  const span = formatSpan(imprest.first_transaction_at, imprest.last_transaction_at);
  return (
    <section className="rp-pimp">
      <header className="rp-pimp-head">
        <div className="rp-pimp-title">
          <strong>{imprest.name}</strong>
          {imprest.is_expense_account && <span className="rp-tag">Payouts account</span>}
          {imprest.closed && <span className="rp-tag">Closed</span>}
          <span className="rp-cell-sub">
            {imprest.assignees.length ? imprest.assignees.map(a => a.name).join(', ') : 'No one assigned'}
          </span>
        </div>
        <UsedMeter pct={imprest.used_pct} />
      </header>
      <div className="rp-pimp-figs">
        <span><em>Allocated</em>{formatCurrency(imprest.allocated)}</span>
        <span><em>Spent</em>{formatCurrency(imprest.spent)}</span>
        <span className={imprest.balance < 0 ? 'neg' : undefined}><em>Balance</em>{formatCurrency(imprest.balance)}</span>
      </div>
      <p className="rp-pimp-span">
        {span ? <>🗓 {plural(imprest.transaction_count, 'transaction')} · {span}</> : 'No transactions yet'}
        {imprest.missing_receipts > 0 && <> · <span className="rp-flag">{imprest.missing_receipts}</span> without receipt</>}
      </p>
      {imprest.transaction_count > 0 && (
        <>
          <button type="button" className="rp-link-btn" onClick={() => setOpen(o => !o)} aria-expanded={open}>
            {open ? 'Hide transactions' : `Show ${plural(imprest.transaction_count, 'transaction')}`}
          </button>
          {open && (
            <div className="rp-table-wrap">
              <table className="rp-table rp-table-compact">
                <thead>
                  <tr><th>Date</th><th>Item</th><th className="num">Qty</th><th className="num">Amount</th><th>Receipt</th></tr>
                </thead>
                <tbody>
                  {imprest.transactions.map(t => (
                    <tr key={t.id}>
                      <td className="nowrap">{formatDate(t.created_at)}</td>
                      <td>
                        <div className="rp-cell-stack rp-cell-stack-tight">
                          <span>{t.item}</span>
                          <span className="rp-cell-sub">{[t.recorded_by, t.mpesa_code].filter(Boolean).join(' · ')}</span>
                        </div>
                      </td>
                      <td className="num">{formatInt(t.quantity)}</td>
                      <td className="num">{formatCurrency(t.price)}</td>
                      <td>{t.has_receipt ? <span className="rp-muted">✓</span> : <span className="rp-flag">None</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={3}>Total</td><td className="num">{formatCurrency(imprest.spent)}</td><td /></tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
};

// Side panel: one project's whole life — figures, every imprest and its transactions.
const ProjectPanel = ({ projectId, onClose }) => {
  const [state, setState] = useState({ loading: true, error: '', data: null });

  useEffect(() => {
    // Mounted once per project (keyed by id), so the initial state is already "loading"
    let live = true;
    reportService.getProjectDetail(projectId)
      .then(res => { if (live) setState({ loading: false, error: '', data: res.data }); })
      .catch(err => {
        console.error(err);
        if (live) setState({ loading: false, error: err.response?.data?.message || 'Couldn’t load this project.', data: null });
      });
    return () => { live = false; };
  }, [projectId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const d = state.data;
  const s = d?.summary;
  const span = s && formatSpan(s.first_transaction_at, s.last_transaction_at);
  const imprestsWithTxns = d ? d.imprests.filter(i => i.transaction_count > 0).length : 0;

  const exportPanel = () => {
    const txns = d.imprests.flatMap(i => i.transactions.map(t => ({ ...t, imprest: i.name })));
    downloadExcel(`gibrocash-project-${d.project.name.replace(/[^\w-]+/g, '-').toLowerCase()}-${todayEAT()}`, [
      { name: 'Imprests', columns: PANEL_IMPREST_COLS, rows: d.imprests },
      { name: 'Transactions', columns: PANEL_TXN_COLS, rows: txns },
    ]);
  };

  return (
    <div className="rp-panel-overlay" onClick={onClose}>
      <aside className="rp-panel" role="dialog" aria-modal="true" aria-label="Project details" onClick={e => e.stopPropagation()}>
        <header className="rp-panel-head">
          <div>
            <h2>{d?.project.name || 'Project'}</h2>
            {d && (
              <p>
                {STATUS_LABELS[d.project.status] || d.project.status} · created {formatDate(d.project.created_at)}
                {d.project.deleted ? ' · deleted' : ''}
              </p>
            )}
          </div>
          <button type="button" className="rp-panel-close" onClick={onClose} aria-label="Close">×</button>
        </header>

        <div className="rp-panel-body">
          {state.loading && (
            <div className="loading-container"><div className="spinner"></div><p>Loading project…</p></div>
          )}
          {state.error && <div className="error-banner">{state.error}</div>}

          {d && (
            <>
              <div className="rp-span-note">
                {span ? (
                  <>
                    <strong>Transactions run {span}</strong>
                    <span>{plural(s.transaction_count, 'transaction')} across {plural(imprestsWithTxns, 'imprest')}</span>
                  </>
                ) : <strong>No transactions on this project yet</strong>}
              </div>

              <div className="rp-panel-figs">
                <div><em>Received</em><strong>{formatCurrency(s.received)}</strong><span>{plural(s.payment_count, 'client payment')}</span></div>
                <div><em>Allocated to imprests</em><strong>{formatCurrency(s.allocated)}</strong></div>
                <div><em>Spent</em><strong>{formatCurrency(s.spent)}</strong>
                  {s.manual_count > 0 && <span>incl. {formatCurrency(s.manual_total)} in {formatInt(s.manual_count)} manual {s.manual_count === 1 ? 'entry' : 'entries'}</span>}
                </div>
                <div><em>Net cost</em><strong>{formatCurrency(s.net_cost)}</strong>
                  {(s.to_store > 0 || s.from_store !== 0) && <span>− {formatCurrency(s.to_store)} to store + {formatCurrency(s.from_store)} from store</span>}
                </div>
                <div className={s.margin < 0 ? 'neg' : undefined}><em>Margin</em><strong>{formatCurrency(s.margin)}</strong>
                  <span>{s.margin_pct !== null ? `${formatPct(s.margin_pct)} of received` : 'No client payments yet'}</span>
                </div>
              </div>

              <div className="rp-panel-section-head">
                <h3>Imprests ({d.imprests.length})</h3>
                <button type="button" className="rp-link-btn" onClick={exportPanel}>Download Excel</button>
              </div>
              {d.imprests.length === 0 && <p className="rp-empty">No imprests on this project.</p>}
              {d.imprests.map((imp, i) => (
                <PanelImprest key={imp.id} imprest={imp} defaultOpen={d.imprests.length === 1 || (i === 0 && imp.transaction_count <= 15)} />
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
};

const ProjectPnlReport = ({ data, csv }) => {
  const [showIdle, setShowIdle] = useState(false);
  const [selected, setSelected] = useState(null);
  const closePanel = useCallback(() => setSelected(null), []);
  const rows = showIdle ? data.projects : data.projects.filter(p => p.has_activity);
  const idleCount = data.projects.length - data.projects.filter(p => p.has_activity).length;
  const t = data.totals;
  const losing = data.projects.filter(p => p.margin < 0).length;
  const select = (r) => setSelected(r.project_id);
  return (
    <>
      <div className="rp-tiles">
        <StatTile label="Received from clients" value={formatCurrency(t.received)} sub={plural(data.projects.length, 'project')} />
        <StatTile label="Net project cost" value={formatCurrency(t.net_cost)}
          sub={`${formatCurrency(t.spent)} spent − ${formatCurrency(t.to_store)} moved to store + ${formatCurrency(t.from_store)} issued from store`} />
        <StatTile label="Margin" value={formatCurrency(t.margin)} tone={t.margin < 0 ? 'neg' : undefined}
          sub={t.margin_pct !== null ? `${formatPct(t.margin_pct)} of received` : 'No client payments yet'} />
        <StatTile label="Spending not on a project" value={formatCurrency(data.unassigned.net_cost)}
          sub={`${plural(data.unassigned.transaction_count, 'transaction')}, all time · not in the figures above`} />
      </div>

      <Card title="Received vs net cost" subtitle={losing ? `${losing} project${losing === 1 ? '' : 's'} cost more than was received` : undefined}>
        <PairedBars rows={data.projects.filter(p => p.has_activity)} onSelect={select} />
      </Card>

      <Card title="Project profit & loss"
        subtitle="Projects created in the period, with figures for each project’s whole life. Net cost = spent − moved to store + issued from store. Click a project to see its imprests."
        onCsv={() => csv('project-pnl', PNL_COLS, rows)}>
        {idleCount > 0 && (
          <label className="rp-check">
            <input type="checkbox" checked={showIdle} onChange={e => setShowIdle(e.target.checked)} />
            Show {plural(idleCount, 'project')} with no money in or out yet
          </label>
        )}
        <ReportTable columns={PNL_COLS} rows={rows} totals={t}
          empty={data.projects.length ? 'None of these projects has money in or out yet.' : 'No projects were created in this period.'}
          onRowClick={select} rowKey={r => r.project_id} selectedKey={selected} />
      </Card>

      {selected && <ProjectPanel key={selected} projectId={selected} onClose={closePanel} />}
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

// ── Transactions report ───────────────────────────────────────
const inEAT = (d, opts) => new Date(d).toLocaleString('en-KE', { ...opts, timeZone: 'Africa/Nairobi' });
const txnDate = (d) => inEAT(d, { day: 'numeric', month: 'short', year: 'numeric' });
const txnTime = (d) => inEAT(d, { hour: '2-digit', minute: '2-digit', hour12: false });
const formatShort = (n) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(n || 0);

// Large in its own right, or one line of a large M-Pesa payment
const isLarge = (r) => r.large || !!r.payment;
const paymentNote = (r) => (r.payment ? `Part of ${formatShort(r.payment.total)} payment (${r.payment.count} lines)` : '');
const largeNote = (r, limit) =>
  [r.large && `Over ${formatShort(limit)}`, paymentNote(r)].filter(Boolean).join('; ');

const sumPrice = (rows) => rows.reduce((s, r) => s + r.price, 0);

// Transactions grouped under a common title become one line (one entry in QuickBooks), placed where
// the newest of them was. Only the transactions in the period and project being viewed count towards
// it; `outside` says what else the group holds. What has been exported stays a line of its own, so
// the rest of the group can still go out without repeating it. A line's members are what it stands for; an ordinary
// transaction has none.
const groupLine = (key, members, listed) => {
  const { group } = members[0];
  const joined = (values) => [...new Set(values.filter(Boolean))].join(', ');
  const vat = members.reduce((s, m) => s + m.vat_charged, 0);
  const price = sumPrice(members);
  const ticks = members.map(m => m.quickbooks);
  const ticked = ticks.filter(Boolean);
  const first = members[members.length - 1].created_at;
  return {
    ...members[0],
    id: key, group_id: group.id, item: group.title, members,
    first_at: txnDate(first) === txnDate(members[0].created_at) ? null : first,
    outside: group.count > listed.length ? { count: group.count - listed.length, total: group.total - sumPrice(listed) } : null,
    ticked_count: ticked.length,
    // Any of the group, on this line or another
    group_ticked: listed.some(m => m.quickbooks),
    project_name: joined(members.map(m => m.project_name || 'No project')),
    manual: false, quantity: 1, unit_price: price - vat, vat_charged: vat, price,
    imprest_name: joined(members.map(m => m.imprest_name)),
    recorded_by: joined(members.map(m => m.recorded_by)),
    categories: [...new Set(members.flatMap(m => m.categories))],
    recipient_name: joined(members.map(m => m.recipient_name)),
    recipient_phone: joined(members.map(m => m.recipient_phone)),
    mpesa_code: joined(members.map(m => m.mpesa_code)),
    has_receipt: members.every(m => m.has_receipt),
    // The limit is about single transactions, so a group's total never counts as one
    large: false, payment: null,
    quickbooks: ticked.length === members.length ? { ...ticked[0], amount: ticked.reduce((s, t) => s + t.amount, 0) } : null,
  };
};
const toLines = (txns) => {
  const groups = new Map();
  const keyOf = (t) => (t.group ? `${t.group.id}|${t.quickbooks?.exported_at || ''}` : t.id);
  const listed = new Map();
  for (const t of txns) {
    if (!groups.has(keyOf(t))) groups.set(keyOf(t), []);
    groups.get(keyOf(t)).push(t);
    if (t.group) listed.set(t.group.id, [...(listed.get(t.group.id) || []), t]);
  }
  return [...groups].map(([key, list]) => (list[0].group ? groupLine(key, list, listed.get(list[0].group.id)) : list[0]));
};
const membersOf = (r) => r.members || [r];
const toTxns = (lines) => lines.flatMap(membersOf);
const memberList = (r) => (r.members || [])
  .map(m => `${m.item} (${[r.first_at && txnDate(m.created_at), formatCurrency(m.price)].filter(Boolean).join(', ')})`).join('; ');
// A group can cover several days
const lineDate = (r) => (r.first_at ? `${txnDate(r.first_at)} – ${txnDate(r.created_at)}` : txnDate(r.created_at));
const lineTime = (r) => (r.first_at ? '' : txnTime(r.created_at));

const exportedAt = (r) => r.quickbooks?.exported_at || null;
// Edited since it was ticked or exported, so QuickBooks may hold the old amount
const qbChanged = (r) => !!r.quickbooks && Math.abs(r.quickbooks.amount - r.price) > 0.009;

const txnCols = (limit) => [
  { key: 'date', label: 'Date', type: 'text', value: lineDate },
  { key: 'time', label: 'Time', type: 'text', value: lineTime },
  { key: 'item', label: 'Item', type: 'text' },
  { key: 'project_name', label: 'Project', type: 'text', value: r => r.project_name || 'No project' },
  { key: 'imprest_name', label: 'Imprest', type: 'text' },
  { key: 'recorded_by', label: 'Recorded by', type: 'text' },
  { key: 'categories', label: 'Category', type: 'text', value: r => r.categories.join(', ') },
  { key: 'recipient_name', label: 'Recipient', type: 'text' },
  { key: 'recipient_phone', label: 'Recipient number', type: 'text' },
  { key: 'mpesa_code', label: 'M-Pesa code', type: 'text' },
  { key: 'quantity', label: 'Qty', type: 'int' },
  { key: 'unit_price', label: 'Unit price', type: 'money' },
  { key: 'vat_charged', label: 'VAT', type: 'money' },
  { key: 'price', label: 'Amount', type: 'money' },
  { key: 'flag', label: `Over ${formatShort(limit)}`, type: 'text', value: r => largeNote(r, limit) },
  { key: 'has_receipt', label: 'Receipt', type: 'text', value: r => (r.has_receipt ? 'Yes' : 'No') },
  { key: 'quickbooks_at', label: 'Ticked on', type: 'text', value: r => (r.quickbooks ? txnDate(r.quickbooks.marked_at) : '') },
  { key: 'members', label: 'Group contains', type: 'text', value: memberList },
];

// tick: { busy, allTicked, toggle(row), toggleAll() }
// picking: null, or while choosing what to group: { has(row), toggle(row), blocked(row) → why not, or '' }
// groups: { isOpen(row), toggle(row), ungroup(row) }
const txnScreenCols = (limit, multiDay, tick, picking, groups) => [
  picking ? {
    key: 'pick', type: 'text', label: 'Group',
    render: r => {
      if (r.memberOf) return null;
      const why = picking.blocked(r);
      return (
        <input type="checkbox" className="rp-tick-box" checked={picking.has(r)} disabled={tick.busy || (!!why && !picking.has(r))}
          aria-label={`${r.item}: add to group`} title={why || 'Add to the group'} onChange={() => picking.toggle(r)} />
      );
    },
  } : {
    key: 'quickbooks', type: 'text', className: () => 'nowrap',
    label: (
      <label className="rp-tick" title="Tick or untick everything listed, for export">
        <input type="checkbox" checked={tick.allTicked} disabled={tick.busy} onChange={tick.toggleAll} /> Export
      </label>
    ),
    render: r => !r.memberOf && (<>
      <input type="checkbox" className="rp-tick-box" checked={!!r.quickbooks} disabled={tick.busy}
        aria-label={`${r.item}: tick for export`} onChange={() => tick.toggle(r)}
        title={r.quickbooks ? `Ticked ${txnDate(r.quickbooks.marked_at)}${r.quickbooks.marked_by ? ` by ${r.quickbooks.marked_by}` : ''}` : 'Tick to export it to QuickBooks'} />
      {exportedAt(r) && (
        <span className="rp-exported" title={`Exported ${txnDate(exportedAt(r))} ${txnTime(exportedAt(r))}`}>Exported</span>
      )}
    </>),
  },
  {
    key: 'time', label: multiDay ? 'Date' : 'Time', type: 'text', className: () => 'nowrap',
    render: r => (multiDay ? (
      <div className="rp-cell-stack rp-cell-stack-tight">
        <span>{lineDate(r)}</span>
        <span className="rp-cell-sub">{lineTime(r)}</span>
      </div>
    ) : txnTime(r.created_at)),
  },
  {
    key: 'item', label: 'Item', type: 'text',
    render: r => (
      <div className="rp-cell-stack">
        <span className={r.members ? 'rp-cell-main' : undefined}>{r.item}</span>
        {r.categories.length > 0 && <span className="rp-cell-sub">{r.categories.join(', ')}</span>}
        {r.members && (
          <span className="rp-group-actions">
            <button type="button" className="rp-link-btn" aria-expanded={groups.isOpen(r)} onClick={() => groups.toggle(r)}>
              {groups.isOpen(r) ? 'Hide' : 'Show'} {plural(r.members.length, 'transaction')}
            </button>
            {r.outside && (
              <span className="rp-cell-sub">+ {formatInt(r.outside.count)} more ({formatCurrency(r.outside.total)}) outside this filter</span>
            )}
            {!r.quickbooks && r.ticked_count > 0 && (
              <span className="rp-cell-sub">{formatInt(r.ticked_count)} of {formatInt(r.members.length)} already ticked</span>
            )}
            {!picking && !r.group_ticked && (
              <button type="button" className="rp-link-btn" disabled={tick.busy} onClick={() => groups.ungroup(r)}>Ungroup</button>
            )}
          </span>
        )}
      </div>
    ),
  },
  {
    key: 'project', label: 'Project', type: 'text',
    render: r => (
      <div className="rp-cell-stack rp-cell-stack-tight">
        <span>{r.project_name || <span className="rp-muted">No project</span>}</span>
        <span className="rp-cell-sub">{r.imprest_name}</span>
      </div>
    ),
  },
  { key: 'recorded_by', label: 'Recorded by', type: 'text' },
  {
    key: 'recipient', label: 'Paid to', type: 'text',
    render: r => (r.recipient_name || r.recipient_phone || r.mpesa_code ? (
      <div className="rp-cell-stack rp-cell-stack-tight">
        <span>{r.recipient_name || r.recipient_phone || '—'}</span>
        {r.mpesa_code && <span className="rp-cell-sub">{r.mpesa_code}</span>}
      </div>
    ) : <span className="rp-muted">—</span>),
  },
  { key: 'has_receipt', label: 'Receipt', type: 'text', render: r => (r.has_receipt ? <span className="rp-muted">✓</span> : <span className="rp-flag">None</span>) },
  {
    key: 'price', label: 'Amount', type: 'money',
    render: r => (
      <div className="rp-amount">
        <span className={isLarge(r) ? 'rp-cell-main' : undefined}>{formatCurrency(r.price)}</span>
        {r.large && <span className="rp-large-badge">Over {formatShort(limit)}</span>}
        {r.payment && <span className="rp-large-badge part">{paymentNote(r)}</span>}
        {qbChanged(r) && <span className="rp-changed">Was {formatCurrency(r.quickbooks.amount)} when {exportedAt(r) ? 'exported' : 'ticked'}</span>}
      </div>
    ),
  },
];

const QB_FILTERS = [
  { id: 'any', label: 'Any' },
  { id: 'no', label: 'Not ticked' },
  { id: 'yes', label: 'Ticked' },
  { id: 'exported', label: 'Exported' },
];

// Lines to show for the transactions. filters: { largeOnly, qb, batch, search } — the list and every download
// go through this. A group matches if its title or anything in it does, and then shows whole.
const filterTxns = (txns, { largeOnly, qb, batch, search }) => {
  const q = search.trim().toLowerCase();
  // batch: one export, by its exported_at. Ignored when none of it is in the period.
  const oneBatch = qb === 'exported' && batch && txns.some(t => exportedAt(t) === batch);
  return toLines(txns).filter(r => {
    if (largeOnly && !membersOf(r).some(isLarge)) return false;
    if (qb === 'yes' && (!r.quickbooks || exportedAt(r))) return false;
    if (qb === 'exported' && !exportedAt(r)) return false;
    if (oneBatch && exportedAt(r) !== batch) return false;
    if (qb === 'no' && r.quickbooks) return false;
    if (!q) return true;
    return [r, ...membersOf(r)]
      .flatMap(t => [t.item, t.project_name, t.imprest_name, t.recorded_by, t.recipient_name, t.recipient_phone, t.mpesa_code, ...t.categories])
      .some(s => (s || '').toLowerCase().includes(q));
  });
};

// What a download holds, of the lines listed: those ticked and not exported yet or, while looking at
// the exported ones, those again
const exportTxns = (txns, filters) =>
  filterTxns(txns, filters).filter(r => r.quickbooks && (filters.qb === 'exported' || !exportedAt(r)));

const txnSummary = (rows) => {
  const single = rows.filter(r => r.large);
  const parts = rows.filter(r => !r.large && r.payment);
  const noReceipt = rows.filter(r => !r.has_receipt);
  const notInQb = rows.filter(r => !exportedAt(r));
  return {
    count: rows.length, total: sumPrice(rows),
    singleCount: single.length, singleTotal: sumPrice(single),
    partCount: parts.length, partTotal: sumPrice(parts),
    noReceiptCount: noReceipt.length, noReceiptTotal: sumPrice(noReceipt),
    notInQbCount: notInQb.length, notInQbTotal: sumPrice(notInQb),
  };
};

const TXN_PAGE = 200;
// Laying out a PDF blocks the page, and takes minutes past a thousand rows
const PDF_MAX_ROWS = 300;

const TransactionsReport = ({ data, onCsv, filters, setFilters, onPickDay, onMarked, onRegrouped }) => {
  const [limitRows, setLimitRows] = useState(TXN_PAGE);
  const [busy, setBusy] = useState(false);
  const [tickError, setTickError] = useState('');
  const [openGroups, setOpenGroups] = useState(() => new Set());
  // null, or { ids: Set of line ids, title } while choosing transactions to group
  const [draft, setDraft] = useState(null);
  const { largeOnly, qb, search } = filters;
  const { from, to } = data.range;
  const limit = data.large_amount;
  const multiDay = !from || from !== to;
  const rows = useMemo(() => filterTxns(data.transactions, filters), [data, filters]);
  const s = useMemo(() => txnSummary(data.transactions), [data]);
  const lines = useMemo(() => toLines(data.transactions), [data]);
  const largeCount = lines.filter(r => membersOf(r).some(isLarge)).length;
  const qbCounts = {
    no: lines.filter(r => !r.quickbooks).length,
    yes: lines.filter(r => r.quickbooks && !exportedAt(r)).length,
    exported: lines.filter(exportedAt).length,
  };
  // Each export these transactions went out in, newest first
  const batches = [...new Set(lines.map(exportedAt).filter(Boolean))].sort().reverse();
  const titles = useMemo(() => [...new Set(data.transactions.map(t => t.group?.title).filter(Boolean))], [data]);
  const shown = rows.slice(0, limitRows);

  // Runs a change with the ticks and buttons held; true if it went through
  const save = async (change, failed) => {
    setBusy(true);
    setTickError('');
    try {
      await change();
      return true;
    } catch (err) {
      console.error(err);
      setTickError(err.response?.data?.message || failed);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const mark = (list, inQb) => save(async () => {
    const res = await reportService.setQuickbooks(toTxns(list).map(r => r.id), inQb);
    onMarked(res.data.marks);
  }, 'Couldn’t save the tick. Please try again.');
  // Ticking everything leaves what was exported alone
  const pending = rows.filter(r => !exportedAt(r));
  const allTicked = pending.length > 0 && pending.every(r => r.quickbooks);
  const tick = {
    busy, allTicked,
    toggle: (r) => {
      if (exportedAt(r) && !window.confirm(
        `“${r.item}” was exported on ${txnDate(exportedAt(r))}. Untick it, so that it can be exported again?`)) return;
      mark([r], !r.quickbooks);
    },
    toggleAll: () => {
      const list = allTicked ? pending : pending.filter(r => !r.quickbooks);
      if (!list.length) return;
      const ask = allTicked ? `Untick all ${plural(toTxns(list).length, 'listed transaction')}?`
        : `Tick ${plural(toTxns(list).length, 'listed transaction')} (${formatCurrency(sumPrice(list))}) for export to QuickBooks?`;
      if (window.confirm(ask)) mark(list, !allTicked);
    },
  };

  // Picked lines still on the report, whether or not the filters show them now
  const picked = draft ? lines.filter(r => draft.ids.has(r.id)) : [];
  const pickedTxns = toTxns(picked);
  const picking = draft && {
    has: (r) => draft.ids.has(r.id),
    blocked: (r) => {
      if (r.quickbooks || r.group_ticked) return r.quickbooks ? 'Already ticked' : 'Part of this group is already ticked';
      if (membersOf(r).some(isLarge)) return `Over ${formatShort(limit)}, so it stays on its own line`;
      return '';
    },
    toggle: (r) => setDraft(d => {
      const ids = new Set(d.ids);
      if (ids.has(r.id)) ids.delete(r.id); else ids.add(r.id);
      // Picking a group first means adding to it or renaming it, so start from its title
      return { ids, title: d.title || (ids.has(r.id) && r.members ? r.item : '') };
    }),
  };
  const createGroup = async (e) => {
    e.preventDefault();
    const done = await save(async () => {
      await reportService.createGroup(draft.title.trim(), pickedTxns.map(t => t.id));
      await onRegrouped();
    }, 'Couldn’t create the group. Please try again.');
    if (done) setDraft(null);
  };
  const groups = {
    isOpen: (r) => openGroups.has(r.id),
    toggle: (r) => setOpenGroups(prev => {
      const next = new Set(prev);
      if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
      return next;
    }),
    ungroup: (r) => {
      if (!window.confirm(`Ungroup “${r.item}”? Its ${plural(r.members.length + (r.outside?.count || 0), 'transaction')} go back to separate lines.`)) return;
      save(async () => {
        await reportService.deleteGroup(r.group_id);
        await onRegrouped();
      }, 'Couldn’t ungroup. Please try again.');
    },
  };
  // Opened groups list their transactions underneath
  const tableRows = shown.flatMap(r => (r.members && openGroups.has(r.id) ? [r, ...r.members.map(m => ({ ...m, memberOf: r.id }))] : [r]));

  return (
    <>
      <div className="rp-days" role="group" aria-label="Spending by day">
        {data.days.map((d, i) => {
          const selected = from === d.date && to === d.date;
          const name = i === 0 ? 'Today' : i === 1 ? 'Yesterday' : dayLabel(d.date, { weekday: 'long' });
          return (
            <button type="button" key={d.date} aria-pressed={selected} title={formatCurrency(d.total)}
              className={`rp-day${selected ? ' active' : ''}`} onClick={() => onPickDay(d.date)}>
              <span className="rp-day-name">{name}</span>
              <span className="rp-tile-sub">{dayLabel(d.date, { day: 'numeric', month: 'short' })}</span>
              <strong>{formatShort(d.total)}</strong>
              <span className="rp-tile-sub">{plural(d.count, 'transaction')}</span>
            </button>
          );
        })}
      </div>

      <div className="rp-tiles rp-tiles-5">
        <StatTile label={`Spent · ${rangeLabel(from, to)}`} value={formatCurrency(s.total)} sub={plural(s.count, 'transaction')} />
        <StatTile label={`Single transactions over ${formatShort(limit)}`} value={formatCurrency(s.singleTotal)}
          sub={plural(s.singleCount, 'transaction')} tone={s.singleCount ? 'large' : undefined} />
        <StatTile label={`Smaller lines of payments over ${formatShort(limit)}`} value={formatCurrency(s.partTotal)}
          sub={plural(s.partCount, 'transaction')} tone={s.partCount ? 'large' : undefined} />
        <StatTile label="Without receipt" value={formatCurrency(s.noReceiptTotal)} sub={plural(s.noReceiptCount, 'transaction')} />
        <StatTile label="Not yet exported" value={formatCurrency(s.notInQbTotal)} sub={plural(s.notInQbCount, 'transaction')} />
      </div>

      {tickError && <div className="error-banner">{tickError}</div>}

      <Card title="Transactions"
        subtitle="Dated by when they were recorded. Tick what should go to QuickBooks, then export. Exported lines are left out of the next export; find them under “Exported”."
        onCsv={onCsv}>
        {!draft && (
          <button type="button" className="rp-action-btn" disabled={busy || lines.length < 2}
            onClick={() => setDraft({ ids: new Set(), title: '' })}>
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
              <path d="M8 1.5 14.5 5 8 8.5 1.5 5z" /><path d="M1.5 8 8 11.5 14.5 8" /><path d="M1.5 11 8 14.5 14.5 11" />
            </svg>
            Group small transactions
          </button>
        )}
        <div className="rp-filter-row">
          <div className="rp-chips" role="group" aria-label="Show transactions">
            <button type="button" className={`rp-chip${largeOnly ? '' : ' active'}`} aria-pressed={!largeOnly}
              onClick={() => setFilters({ largeOnly: false })}>All ({formatInt(lines.length)})</button>
            <button type="button" className={`rp-chip${largeOnly ? ' active' : ''}`} aria-pressed={largeOnly}
              onClick={() => setFilters({ largeOnly: true })}>Over {formatShort(limit)} only ({formatInt(largeCount)})</button>
          </div>
          <div className="rp-chips" role="group" aria-label="Ticked for export">
            {QB_FILTERS.map(f => (
              <button type="button" key={f.id} className={`rp-chip${qb === f.id ? ' active' : ''}`} aria-pressed={qb === f.id}
                onClick={() => setFilters({ qb: f.id, batch: '' })}>
                {f.label}{f.id in qbCounts ? ` (${formatInt(qbCounts[f.id])})` : ''}
              </button>
            ))}
          </div>
          {qb === 'exported' && batches.length > 1 && (
            <label className="rp-field">
              <select aria-label="Which export" value={batches.includes(filters.batch) ? filters.batch : ''}
                onChange={e => setFilters({ batch: e.target.value })}>
                <option value="">All exports</option>
                {batches.map(b => (
                  <option key={b} value={b}>{txnDate(b)} {txnTime(b)} ({plural(lines.filter(r => exportedAt(r) === b).length, 'line')})</option>
                ))}
              </select>
            </label>
          )}
          <input type="search" className="rp-search" placeholder="Search transactions"
            value={search} onChange={e => setFilters({ search: e.target.value })} />
        </div>
        <ReportTable columns={txnScreenCols(limit, multiDay, tick, picking, groups)} rows={tableRows}
          totals={rows.length ? { price: sumPrice(rows) } : null}
          empty={data.transactions.length ? 'No transactions match.' : 'No transactions recorded in this period.'}
          rowClass={r => [isLarge(r) && 'rp-row-large', r.memberOf && 'rp-row-member'].filter(Boolean).join(' ')} />
        {rows.length > shown.length && (
          <p className="rp-note">
            Showing {formatInt(shown.length)} of {formatInt(rows.length)}; the total and downloads cover them all.{' '}
            <button type="button" className="rp-link-btn" onClick={() => setLimitRows(n => n + TXN_PAGE)}>Show more</button>
          </p>
        )}
        {draft && (
          <form className="rp-group-bar" onSubmit={createGroup}>
            <span className="rp-group-count">
              {picked.length ? <><strong>{plural(pickedTxns.length, 'transaction')}</strong> · {formatCurrency(sumPrice(picked))}</>
                : 'Choose the small transactions to show as one line'}
            </span>
            <input type="text" className="rp-search" list="rp-group-titles" maxLength={150} placeholder="Common title, e.g. Site sundries"
              aria-label="Group title" value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} />
            <datalist id="rp-group-titles">{titles.map(t => <option key={t} value={t} />)}</datalist>
            <button type="submit" className="rp-btn-primary" disabled={busy || pickedTxns.length + picked.reduce((n, r) => n + (r.outside?.count || 0), 0) < 2 || !draft.title.trim()}>Create group</button>
            <button type="button" className="rp-link-btn" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
          </form>
        )}
      </Card>
    </>
  );
};

// ── Page ──────────────────────────────────────────────────────
// Transactions needs the Director Transactions permission, which includes Reports: View for the others
const REPORTS = [
  { id: 'transactions', label: 'Transactions', load: (p) => reportService.getTransactions(p) },
  { id: 'spending', label: 'Spending', load: (p) => reportService.getSpending(p) },
  { id: 'pnl', label: 'Project P&L', load: (p) => reportService.getProjectPnl(p) },
  { id: 'imprests', label: 'Imprest status', load: (p) => reportService.getImprestStatus(p) },
];

const Reports = () => {
  const { canDirectorTransactions } = useAuth();
  const reports = REPORTS.filter(r => r.id !== 'transactions' || canDirectorTransactions());
  const [report, setReport] = useState(() => reports[0].id);
  // Transactions keeps its own period (a day, usually); the other reports share one
  const [periods, setPeriods] = useState(() => ({
    transactions: { preset: 'today', range: presetRange('today') },
    other: { preset: 'this_year', range: presetRange('this_year') },
  }));
  const periodKey = report === 'transactions' ? 'transactions' : 'other';
  const { preset, range } = periods[periodKey];
  const setPeriod = (next) => setPeriods(prev => ({ ...prev, [periodKey]: { ...prev[periodKey], ...next } }));
  const [projectFilter, setProjectFilter] = useState('');
  const [projects, setProjects] = useState([]);
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imprestFilter, setImprestFilter] = useState('open');
  const [imprestSearch, setImprestSearch] = useState('');
  const [txnFilters, setTxnFilters] = useState({ largeOnly: false, qb: 'any', batch: '', search: '' });
  // 'pdf', 'excel' or 'csv' while that download is being prepared
  const [exporting, setExporting] = useState('');
  // The export just made: { at, lines, total, params } — shown until the period or project changes
  const [lastExport, setLastExport] = useState(null);
  const requestId = useRef(0);
  const byProject = report === 'transactions' || report === 'spending';

  const customInvalid = preset === 'custom' && range.from && range.to && range.from > range.to;

  const params = useMemo(() => {
    const p = {};
    if (range.from) p.from = range.from;
    if (range.to) p.to = range.to;
    if (byProject && projectFilter) p.project_id = projectFilter;
    return p;
  }, [range, byProject, projectFilter]);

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
  useTabRefresh('/reports', () => {
    // Left open past midnight, "Today" has to move on to the new day (the new range reloads by itself)
    const now = presetRange(preset);
    if (report === 'transactions' && !['day', 'custom'].includes(preset) && (now.from !== range.from || now.to !== range.to)) {
      setPeriod({ range: now });
    } else {
      load(true);
    }
  });

  useEffect(() => {
    projectService.getAll()
      .then(res => setProjects(res.data.projects || []))
      .catch(err => console.error(err));
  }, []);

  const choosePreset = (id) => {
    if (id === 'custom') setPeriod({ preset: id });
    else if (id === 'day') setPeriod({ preset: id, range: { from: range.to || todayEAT(), to: range.to || todayEAT() } });
    else setPeriod({ preset: id, range: presetRange(id) });
  };
  const pickDay = (day) => {
    const named = ['today', 'yesterday'].find(id => presetRange(id).from === day);
    setPeriod({ preset: named || 'day', range: { from: day, to: day } });
  };

  // marks: transaction id → its QuickBooks tick, or null once unticked
  const applyMarks = (marks) => setData(prev => ({
    ...prev,
    transactions: {
      ...prev.transactions,
      transactions: prev.transactions.transactions.map(t => (t.id in marks ? { ...t, quickbooks: marks[t.id] } : t)),
    },
  }));

  const current = data[report];
  // Data for a different range/filter is still on screen while the new one loads
  const stale = loading && !!current;

  const csv = (name, columns, rows) =>
    downloadCsv(fileStem(name, range.from, range.to), columns, rows);

  // Downloads the ticked lines and marks them exported, or downloads exported ones again
  const exportTransactions = async (format) => {
    if (!current) return;
    const again = txnFilters.qb === 'exported';
    const rows = exportTxns(current.transactions, txnFilters);
    if (!rows.length) return;
    if (format === 'pdf' && rows.length > PDF_MAX_ROWS) {
      setError(`A PDF can hold up to ${PDF_MAX_ROWS} lines and ${formatInt(rows.length)} are ticked. Choose a shorter period, or export to Excel.`);
      return;
    }
    setExporting(format);
    setError('');
    const { from, to } = current.range;
    const limit = current.large_amount;
    const columns = txnCols(limit);
    try {
      let blob;
      if (format === 'pdf') {
        const filters = [
          projectName || 'All projects',
          txnFilters.largeOnly && `Only over ${formatShort(limit)}`,
          'Ticked for QuickBooks',
          txnFilters.search.trim() && `Matching “${txnFilters.search.trim()}”`,
        ].filter(Boolean).join(' · ');
        blob = await pdf(
          <TransactionsReportPDF period={rangeLabel(from, to)} filters={filters} limit={limit}
            summary={txnSummary(toTxns(rows))} rows={rows.map(r => ({
              ...r, memberList: memberList(r), date: lineDate(r), time: lineTime(r), paymentNote: paymentNote(r),
            }))} showDate={!from || from !== to} />
        ).toBlob();
      } else if (format === 'csv') {
        blob = csvBlob(columns, rows);
      } else {
        const large = rows.filter(r => membersOf(r).some(isLarge));
        const grouped = rows.filter(r => r.members).flatMap(r => r.members.map(m => ({ ...m, group_title: r.item })));
        blob = excelBlob([
          { name: 'Transactions', columns, rows },
          ...(large.length && !txnFilters.largeOnly ? [{ name: `Over ${formatInt(limit)}`, columns, rows: large }] : []),
          ...(grouped.length ? [{
            name: 'Inside groups',
            columns: [{ key: 'group_title', label: 'Group', type: 'text' }, ...columns.filter(c => c.key !== 'members')],
            rows: grouped,
          }] : []),
        ]);
      }
      // Marked before the file is saved: if that fails, nothing goes out that could go out twice
      if (!again) {
        const txns = toTxns(rows);
        const { marks } = (await reportService.markExported(txns.map(t => t.id), sumPrice(txns))).data;
        applyMarks(marks);
        setLastExport({ at: marks[txns[0].id].exported_at, lines: rows.length, total: sumPrice(rows), params });
      }
      saveBlob(blob, `${fileStem('transactions', from, to)}.${format === 'excel' ? 'xlsx' : format}`);
    } catch (err) {
      console.error(err);
      if (err.isAxiosError) await load(true);
      setError(err.response?.data?.message || (err.isAxiosError
        ? 'The connection dropped while exporting. If the lines now show as exported, download them from “Exported”; otherwise try again.'
        : 'Couldn’t create the file, so nothing was exported. Please try again.'));
    } finally {
      setExporting('');
    }
  };

  const exportExcel = () => {
    if (!current) return;
    if (report === 'transactions') {
      exportTransactions('excel');
      return;
    }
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

  // The transactions report only ever exports what is ticked
  const exportCount = report === 'transactions' && current ? exportTxns(current.transactions, txnFilters).length : null;
  const nothingTicked = exportCount === 0;
  const again = txnFilters.qb === 'exported';
  const countLabel = exportCount ? ` (${formatInt(exportCount)} ${again ? 'exported' : 'ticked'})` : '';
  const exportHint = !nothingTicked ? undefined : again ? 'Nothing listed has been exported' : 'Tick the transactions to export first';

  const projectName = projectFilter === 'none' ? 'Imprests with no project'
    : projects.find(p => String(p.id) === String(projectFilter))?.name;

  return (
    <div className="reports-page">
      <div className="rp-sticky">
        <div className="rp-header">
          <div>
            <h1>Reports</h1>
            <p>
              {report === 'pnl' ? `Projects created: ${rangeLabel(range.from, range.to)} · figures cover each project’s whole life` : rangeLabel(range.from, range.to)}
              {byProject && projectName ? ` · ${projectName}` : ''}
            </p>
          </div>
          <div className="rp-header-actions">
            {report === 'transactions' && (
              <button type="button" className="rp-btn-primary" onClick={() => exportTransactions('pdf')} disabled={!current || loading || !!exporting || nothingTicked}
                title={exportHint}>
                {exporting === 'pdf' ? 'Preparing PDF…' : `Download PDF${countLabel}`}
              </button>
            )}
            <button type="button" className="rp-btn-primary" onClick={exportExcel} disabled={!current || loading || !!exporting || nothingTicked}
              title={exportHint}>
              Export to Excel{countLabel}
            </button>
          </div>
        </div>
        {error && <div className="error-banner">{error}</div>}
        {report === 'transactions' && lastExport?.params === params && !again && (
          <div className="rp-export-note" role="status">
            <span>
              <strong>{plural(lastExport.lines, 'line')} exported</strong> ({formatCurrency(lastExport.total)}). They won’t be in the next export.
            </span>
            <button type="button" className="rp-link-btn"
              onClick={() => setTxnFilters(prev => ({ ...prev, qb: 'exported', batch: lastExport.at }))}>Download again or in another format</button>
            <button type="button" className="rp-link-btn" onClick={() => setLastExport(null)}>Dismiss</button>
          </div>
        )}
      </div>

      <div className="rp-controls">
        <div className="rp-segmented" role="tablist" aria-label="Report">
          {reports.map(r => (
            <button type="button" role="tab" key={r.id} aria-selected={report === r.id}
              className={report === r.id ? 'active' : ''} onClick={() => setReport(r.id)}>
              {r.label}
            </button>
          ))}
        </div>

        <div className="rp-filters">
          <label className="rp-field">
            <span>{report === 'pnl' ? 'Projects created' : 'Period'}</span>
            <select value={preset} onChange={e => choosePreset(e.target.value)}>
              {(report === 'transactions' ? TXN_PRESETS : PRESETS).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          {preset === 'day' && (
            <label className="rp-field">
              <span>Day</span>
              <input type="date" value={range.from} max={todayEAT()}
                onChange={e => e.target.value && setPeriod({ range: { from: e.target.value, to: e.target.value } })} />
            </label>
          )}
          {preset === 'custom' && (
            <>
              <label className="rp-field">
                <span>From</span>
                <input type="date" value={range.from} max={range.to || todayEAT()}
                  onChange={e => setPeriod({ range: { ...range, from: e.target.value } })} />
              </label>
              <label className="rp-field">
                <span>To</span>
                <input type="date" value={range.to} min={range.from || undefined}
                  onChange={e => setPeriod({ range: { ...range, to: e.target.value } })} />
              </label>
            </>
          )}
          {byProject && (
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

      <div className={`rp-body${stale ? ' stale' : ''}`} aria-busy={loading}>
        {!current && loading && (
          <div className="loading-container">
            <div className="spinner"></div>
            <p>Loading report…</p>
          </div>
        )}
        {current && report === 'transactions' && (
          <TransactionsReport key={`${current.range.from}|${current.range.to}`} data={current}
            onCsv={exportCount && !exporting ? () => exportTransactions('csv') : undefined} filters={txnFilters} setFilters={next => setTxnFilters(prev => ({ ...prev, ...next }))}
            onPickDay={pickDay} onMarked={applyMarks} onRegrouped={() => load(true)} />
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
