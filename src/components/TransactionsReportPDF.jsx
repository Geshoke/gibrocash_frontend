import { Document, Page, Text, View, Image, StyleSheet } from '@react-pdf/renderer';
import logo from '../assets/gibroLogo.png';
import { COMPANY } from '../utils/company';

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 8, paddingTop: 28, paddingBottom: 40, paddingHorizontal: 28, color: '#333' },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  company: { fontSize: 9, color: '#555', marginBottom: 4 },
  title: { fontSize: 16, fontFamily: 'Helvetica-Bold', color: '#1a365d', marginBottom: 4 },
  period: { fontSize: 10, fontFamily: 'Helvetica-Bold', marginBottom: 2 },
  sub: { fontSize: 8, color: '#555' },
  // gibroLogo.png is 663×474; keep that ratio.
  logo: { width: 70, height: 50 },

  tiles: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tile: { flex: 1, borderWidth: 0.75, borderColor: '#cbd5e0', borderRadius: 4, padding: 7 },
  tileLarge: { backgroundColor: '#fff7e6', borderColor: '#f6ad55' },
  tileLabel: { fontSize: 7, color: '#555', marginBottom: 3 },
  tileValue: { fontSize: 11, fontFamily: 'Helvetica-Bold', marginBottom: 2 },

  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#e2e8f0', borderLeftWidth: 2.5, borderLeftColor: '#fff', paddingVertical: 4 },
  rowLarge: { backgroundColor: '#fff7e6', borderLeftColor: '#dd6b20' },
  head: { backgroundColor: '#1a365d', borderLeftColor: '#1a365d' },
  headText: { color: '#fff', fontFamily: 'Helvetica-Bold', fontSize: 7.5 },
  total: { borderTopWidth: 1, borderTopColor: '#333', borderBottomWidth: 0 },
  cell: { paddingHorizontal: 4 },
  right: { textAlign: 'right' },
  bold: { fontFamily: 'Helvetica-Bold' },
  small: { fontSize: 6.5, color: '#666', marginTop: 1 },
  flag: { fontSize: 6.5, color: '#9c4221', fontFamily: 'Helvetica-Bold', marginTop: 1 },
  empty: { padding: 12, color: '#666' },

  footer: {
    position: 'absolute', bottom: 18, left: 28, right: 28, flexDirection: 'row', justifyContent: 'space-between',
    fontSize: 7, color: '#888', borderTopWidth: 0.5, borderTopColor: '#ddd', paddingTop: 5,
  },
});

const W = { when: '8%', item: '24%', project: '19%', by: '11%', to: '14%', receipt: '6%', amount: '18%' };

const money = (n) => new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' }).format(n || 0);
const short = (n) => new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(n || 0);
const count = (n) => `${n} transaction${n === 1 ? '' : 's'}`;

const Cell = ({ width, right, children }) => (
  <View style={[styles.cell, { width }, right ? styles.right : {}]}>{children}</View>
);

const Tile = ({ label, value, sub, large }) => (
  <View style={[styles.tile, large ? styles.tileLarge : {}]}>
    <Text style={styles.tileLabel}>{label}</Text>
    <Text style={styles.tileValue}>{value}</Text>
    <Text style={styles.sub}>{sub}</Text>
  </View>
);

// rows arrive with date, time, paymentNote and memberList (what a group contains) already worded, as on screen
const TransactionsReportPDF = ({ period, filters, limit, summary: s, rows, showDate }) => (
  <Document title={`Transactions - ${period}`}>
    <Page size="A4" orientation="landscape" style={styles.page}>
      <View style={styles.header}>
        <View>
          <Text style={styles.company}>{COMPANY.name}</Text>
          <Text style={styles.title}>Transactions Report</Text>
          <Text style={styles.period}>{period}</Text>
          <Text style={styles.sub}>{filters}</Text>
        </View>
        <Image src={logo} style={styles.logo} />
      </View>

      <View style={styles.tiles}>
        <Tile label="Total spent" value={money(s.total)} sub={count(s.count)} />
        <Tile label={`Single transactions over ${short(limit)}`} value={money(s.singleTotal)} sub={count(s.singleCount)} large={s.singleCount > 0} />
        <Tile label={`Smaller lines of payments over ${short(limit)}`} value={money(s.partTotal)} sub={count(s.partCount)} large={s.partCount > 0} />
        <Tile label="Without receipt" value={money(s.noReceiptTotal)} sub={count(s.noReceiptCount)} />
      </View>

      <View style={[styles.row, styles.head]} fixed>
        <Cell width={W.when}><Text style={styles.headText}>{showDate ? 'Date' : 'Time'}</Text></Cell>
        <Cell width={W.item}><Text style={styles.headText}>Item</Text></Cell>
        <Cell width={W.project}><Text style={styles.headText}>Project / imprest</Text></Cell>
        <Cell width={W.by}><Text style={styles.headText}>Recorded by</Text></Cell>
        <Cell width={W.to}><Text style={styles.headText}>Paid to</Text></Cell>
        <Cell width={W.receipt}><Text style={styles.headText}>Receipt</Text></Cell>
        <Cell width={W.amount} right><Text style={styles.headText}>Amount</Text></Cell>
      </View>

      {rows.length === 0 && <Text style={styles.empty}>No transactions.</Text>}
      {rows.map(r => {
        const large = r.large || !!r.payment;
        return (
          <View key={r.id} style={[styles.row, large ? styles.rowLarge : {}]} wrap={false}>
            <Cell width={W.when}>
              <Text>{showDate ? r.date : r.time}</Text>
              {showDate ? <Text style={styles.small}>{r.time}</Text> : null}
            </Cell>
            <Cell width={W.item}>
              <Text style={r.memberList ? styles.bold : {}}>{r.item}</Text>
              {r.memberList ? <Text style={styles.small}>{r.memberList}</Text> : null}
              {r.categories.length ? <Text style={styles.small}>{r.categories.join(', ')}</Text> : null}
            </Cell>
            <Cell width={W.project}>
              <Text>{r.project_name || 'No project'}</Text>
              <Text style={styles.small}>{r.imprest_name}</Text>
            </Cell>
            <Cell width={W.by}><Text>{r.recorded_by || '—'}</Text></Cell>
            <Cell width={W.to}>
              <Text>{r.recipient_name || r.recipient_phone || '—'}</Text>
              {r.mpesa_code ? <Text style={styles.small}>{r.mpesa_code}</Text> : null}
            </Cell>
            <Cell width={W.receipt}><Text>{r.has_receipt ? 'Yes' : 'None'}</Text></Cell>
            <Cell width={W.amount} right>
              <Text style={large ? styles.bold : {}}>{money(r.price)}</Text>
              {r.large ? <Text style={styles.flag}>Over {short(limit)}</Text> : null}
              {r.payment ? <Text style={styles.flag}>{r.paymentNote}</Text> : null}
            </Cell>
          </View>
        );
      })}

      {rows.length > 0 && (
        <View style={[styles.row, styles.total]} wrap={false}>
          <Cell width="82%"><Text style={styles.bold}>Total</Text></Cell>
          <Cell width={W.amount} right><Text style={styles.bold}>{money(s.total)}</Text></Cell>
        </View>
      )}

      <View style={styles.footer} fixed>
        <Text>Generated {new Date().toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' })} by GibroCash</Text>
        <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </View>
    </Page>
  </Document>
);

export default TransactionsReportPDF;
