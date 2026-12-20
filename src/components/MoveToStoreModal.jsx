import { useState, useEffect, useMemo } from 'react';
import { storeService } from '../services/api';
import '../pages/Store.css';

const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' }).format(amount || 0);

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const isBlank = (v) => v.trim() === '';

let nextKey = 1;
const blankLine = (overrides = {}) => ({
  key: nextKey++,
  mode: 'existing', // existing | new
  search: '',
  storeItemId: '',
  newItem: { name: '', item_type: 'consumable', unit: 'pcs' },
  quantity: '',
  value: '',
  note: '',
  ...overrides,
});

/**
 * Puts (part of) a paid transaction into the company store. One transaction can fill
 * several store items at once (e.g. "20 jerricans + 5 hammers"), each as more of an
 * existing item or as a new one. Quantities are in each item's store units.
 * One line may leave its value blank: it takes whatever is left of the transaction.
 * `remainingValue` is how much of the transaction hasn't been moved yet.
 */
const MoveToStoreModal = ({ transaction, remainingValue, onClose, onMoved }) => {
  const nothingMovedYet = Math.abs(remainingValue - (transaction.price || 0)) < 0.005;

  const [items, setItems]               = useState([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [lines, setLines] = useState(() => [blankLine({
    newItem: { name: transaction.item || '', item_type: 'consumable', unit: 'pcs' },
    quantity: nothingMovedYet ? String(transaction.quantity || '') : '',
    value: String(remainingValue),
  })]);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');

  useEffect(() => {
    storeService.list()
      .then(res => {
        const list = res.data.items || [];
        setItems(list);
        if (list.length === 0) setLines(ls => ls.map(l => ({ ...l, mode: 'new' })));
      })
      .catch(err => console.error('Failed to load store items:', err))
      .finally(() => setItemsLoading(false));
  }, []);

  const updateLine = (key, changes) =>
    setLines(ls => ls.map(l => (l.key === key ? { ...l, ...changes } : l)));

  const givenTotal = round2(lines.reduce((s, l) => s + (isBlank(l.value) ? 0 : parseFloat(l.value) || 0), 0));
  const blankCount = lines.filter(l => isBlank(l.value)).length;
  const leftOver = round2(remainingValue - givenTotal);
  // What the blank line will get when saved (only one may be blank)
  const blankShare = blankCount === 1 ? Math.max(0, leftOver) : 0;
  const lineValue = (l) => (isBlank(l.value) ? blankShare : parseFloat(l.value) || 0);
  const movingTotal = round2(givenTotal + blankShare);
  const overBy = round2(givenTotal - remainingValue);

  // The new line takes what's left; a line that was already doing so keeps its current share
  const addLine = () => {
    setError('');
    setLines(ls => [
      ...ls.map(l => (isBlank(l.value) ? { ...l, value: String(blankShare) } : l)),
      blankLine({ mode: items.length === 0 ? 'new' : 'existing' }),
    ]);
  };

  const removeLine = (key) => setLines(ls => ls.filter(l => l.key !== key));

  const save = async () => {
    for (const [i, l] of lines.entries()) {
      const label = lines.length > 1 ? `Item ${i + 1}: ` : '';
      if (l.mode === 'existing' && !l.storeItemId) { setError(`${label}choose the store item, or create a new one.`); return; }
      if (l.mode === 'new' && !l.newItem.name.trim()) { setError(`${label}give the new item a name.`); return; }
      if (!(parseFloat(l.quantity) > 0)) { setError(`${label}enter how many are going into the store.`); return; }
      if (!isBlank(l.value) && !(parseFloat(l.value) >= 0)) { setError(`${label}the value can't be negative.`); return; }
    }
    if (blankCount > 1) { setError('Give a value for every item except one — that one takes what\'s left.'); return; }
    if (overBy > 0.005) {
      setError(`The items add up to ${formatCurrency(givenTotal)}, but only ${formatCurrency(remainingValue)} is left to move.`);
      return;
    }
    if (blankCount === 1 && blankShare <= 0) { setError('Nothing is left for the item with no value — give it one.'); return; }

    setSaving(true);
    setError('');
    try {
      const body = {
        lines: lines.map(l => {
          const line = { quantity: parseFloat(l.quantity), note: l.note };
          if (!isBlank(l.value)) line.total_cost = parseFloat(l.value);
          if (l.mode === 'existing') line.store_item_id = l.storeItemId;
          else line.new_item = l.newItem;
          return line;
        }),
      };
      const res = await storeService.moveTransaction(transaction.id, body);
      onMoved(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to move to the store.');
      setSaving(false);
    }
  };

  const projectName = transaction.imprest?.project?.name;

  return (
    <div className="st-modal-overlay" onClick={() => !saving && onClose()}>
      <div className="st-modal" onClick={e => e.stopPropagation()}>
        <div className="st-modal-header">
          <div>
            <h3>Move to Store</h3>
            <p>
              {transaction.item} &middot; {formatCurrency(transaction.price)}
              {!nothingMovedYet && <> &middot; {formatCurrency(remainingValue)} left to move</>}
            </p>
          </div>
          <button className="close-preview-btn" onClick={onClose} disabled={saving}>&times;</button>
        </div>

        <div className="st-form">
          {lines.map((line, index) => (
            <MoveLine
              key={line.key}
              line={line}
              index={index}
              multiple={lines.length > 1}
              items={items}
              itemsLoading={itemsLoading}
              takenIds={lines.filter(l => l.key !== line.key && l.mode === 'existing' && l.storeItemId).map(l => l.storeItemId)}
              takesRest={isBlank(line.value) && blankCount === 1}
              value={lineValue(line)}
              onChange={changes => updateLine(line.key, changes)}
              onRemove={() => removeLine(line.key)}
              disabled={saving}
            />
          ))}

          <button type="button" className="st-link-btn st-add-line" onClick={addLine} disabled={saving}>
            + Add another item from this transaction
          </button>

          <p className={`st-cost-note${overBy > 0.005 ? ' over' : ''}`}>
            {overBy > 0.005 ? (
              <>The items add up to {formatCurrency(givenTotal)} — {formatCurrency(overBy)} more than the {formatCurrency(remainingValue)} left to move.</>
            ) : (
              <>
                {formatCurrency(movingTotal)} moves off this
                {projectName ? ` project (${projectName})` : ' project'} and into the store
                {lines.length > 1 && <> across {lines.length} items</>}.
                {movingTotal < remainingValue - 0.005 && <> {formatCurrency(remainingValue - movingTotal)} stays on the project.</>}
              </>
            )}
          </p>
          {error && <p className="st-error">{error}</p>}

          <div className="st-form-actions">
            <button className="st-btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
            <button className="st-btn-primary" onClick={save} disabled={saving}>
              {saving ? 'Moving…' : lines.length > 1 ? `Move ${lines.length} items to Store` : 'Move to Store'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// One store item being filled from the transaction
const MoveLine = ({ line, index, multiple, items, itemsLoading, takenIds, takesRest, value, onChange, onRemove, disabled }) => {
  const matches = useMemo(() => {
    const q = line.search.trim().toLowerCase();
    const available = items.filter(i => !takenIds.includes(i.id));
    return q ? available.filter(i => i.name.toLowerCase().includes(q) || (i.category || '').toLowerCase().includes(q)) : available;
  }, [items, takenIds, line.search]);

  const chosen = items.find(i => i.id === line.storeItemId);
  const unit = line.mode === 'existing' ? chosen?.unit : line.newItem.unit;
  const qty = parseFloat(line.quantity) || 0;
  const setNewItem = (changes) => onChange({ newItem: { ...line.newItem, ...changes } });

  return (
    <div className={multiple ? 'st-move-line' : 'st-form'}>
      {multiple && (
        <div className="st-move-line-header">
          <h4>Item {index + 1}</h4>
          <button type="button" className="st-link-btn danger" onClick={onRemove} disabled={disabled}>Remove</button>
        </div>
      )}

      <div className="st-tabs">
        <button className={`st-tab${line.mode === 'existing' ? ' active' : ''}`} onClick={() => onChange({ mode: 'existing' })} disabled={items.length === 0}>
          Existing item
        </button>
        <button className={`st-tab${line.mode === 'new' ? ' active' : ''}`} onClick={() => onChange({ mode: 'new' })}>
          New item
        </button>
      </div>

      {line.mode === 'existing' ? (
        chosen ? (
          <div className="st-chosen-item">
            <div className="st-list-main">
              <span className="st-list-name">{chosen.name}</span>
              <span className="st-list-sub">
                <span className={`st-dot ${chosen.item_type}`} />
                {chosen.item_type === 'tool' ? 'Tool' : 'Consumable'}{chosen.category && <> · {chosen.category}</>}
                {' '}· {chosen.quantity_in_store} {chosen.unit} in store
              </span>
            </div>
            <button type="button" className="st-link-btn" onClick={() => onChange({ storeItemId: '' })} disabled={disabled}>Change</button>
          </div>
        ) : (
          <div className="st-field">
            <input
              className="st-search"
              type="search"
              placeholder="Search the store…"
              value={line.search}
              onChange={e => onChange({ search: e.target.value })}
            />
            <ul className="st-list st-pick-list">
              {itemsLoading && <li className="st-muted st-pick-empty">Loading…</li>}
              {!itemsLoading && matches.length === 0 && <li className="st-muted st-pick-empty">No match — create a new item instead.</li>}
              {matches.map(i => (
                <li key={i.id} className="st-list-item" onClick={() => onChange({ storeItemId: i.id })}>
                  <div className="st-list-main">
                    <span className="st-list-name">{i.name}</span>
                    <span className="st-list-sub">
                      <span className={`st-dot ${i.item_type}`} />
                      {i.item_type === 'tool' ? 'Tool' : 'Consumable'}{i.category && <> · {i.category}</>}
                    </span>
                  </div>
                  <div className="st-list-figures">
                    <span className="st-list-qty">{i.quantity_in_store} <small>{i.unit}</small></span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : (
        <>
          <label className="st-field">
            <span>Item name</span>
            <input type="text" value={line.newItem.name} onChange={e => setNewItem({ name: e.target.value })}
              placeholder="e.g. Foam jerrican 20L" />
          </label>
          <div className="st-type-picker">
            {[
              { value: 'consumable', title: 'Consumable', hint: 'Used up. Cost goes to the project it’s issued to.' },
              { value: 'tool', title: 'Tool / Equipment', hint: 'Reused. Stays company property.' },
            ].map(opt => (
              <button
                type="button"
                key={opt.value}
                className={`st-type-option${line.newItem.item_type === opt.value ? ' active' : ''}`}
                onClick={() => setNewItem({ item_type: opt.value })}
              >
                <strong>{opt.title}</strong>
                <span>{opt.hint}</span>
              </button>
            ))}
          </div>
          <label className="st-field">
            <span>Unit</span>
            <input type="text" value={line.newItem.unit} onChange={e => setNewItem({ unit: e.target.value })}
              placeholder="pcs, jerrican, box…" />
          </label>
        </>
      )}

      <div className="st-field-row">
        <label className="st-field">
          <span>Quantity going into store{unit && <em> ({unit})</em>}</span>
          <input type="number" min="0" step="any" value={line.quantity} onChange={e => onChange({ quantity: e.target.value })} />
        </label>
        <label className="st-field">
          <span>Value (KES) {takesRest && <em>— takes what’s left</em>}</span>
          <input
            type="number" min="0" step="0.01" value={line.value}
            placeholder={takesRest ? String(value) : 'Leave blank for what’s left'}
            onChange={e => onChange({ value: e.target.value })}
          />
        </label>
      </div>

      <label className="st-field">
        <span>Note <em>(optional)</em></span>
        <input type="text" value={line.note} onChange={e => onChange({ note: e.target.value })} placeholder="e.g. 5 used on site the same day" />
      </label>

      {qty > 0 && (
        <p className="st-muted st-line-unit">
          {qty} {unit || 'pcs'} at {formatCurrency(value / qty)} each = {formatCurrency(value)}
        </p>
      )}
    </div>
  );
};

export default MoveToStoreModal;
