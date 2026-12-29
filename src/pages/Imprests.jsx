import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { imprestService, userService, projectService, imageService, proposalService, transactionService } from '../services/api';
import { useTabRefresh } from '../hooks/useTabRefresh';
import './Imprests.css';

const Imprests = () => {
  const { user, isSuperAdmin, canViewAllImprests, canCreateTransactions } = useAuth();
  const [imprests, setImprests] = useState([]);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Images panel
  const [selectedImprest, setSelectedImprest] = useState(null);
  const [imprestImages, setImprestImages] = useState([]);
  const [loadingImages, setLoadingImages] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState(null);

  // Panel tabs
  const [activeTab, setActiveTab] = useState('attachments');
  const [imprestTransactions, setImprestTransactions] = useState([]);
  const [loadingTransactions, setLoadingTransactions] = useState(false);

  // Add transaction modal
  const EMPTY_ADD_TXN_FORM = { item: '', quantity: '', unitPrice: '', vat_charged: '' };
  const [addTxnOpen, setAddTxnOpen]       = useState(false);
  const [addTxnForm, setAddTxnForm]       = useState(EMPTY_ADD_TXN_FORM);
  const [addTxnFile, setAddTxnFile]       = useState(null);
  const [addTxnSaving, setAddTxnSaving]   = useState(false);
  const [addTxnError, setAddTxnError]     = useState('');

  // Proposal modal
  const [proposalModal, setProposalModal] = useState(null);
  const [loadingProposal, setLoadingProposal] = useState(false);

  // Slide panel (admin features)
  const [panelImprest, setPanelImprest] = useState(null);
  const [allUsers, setAllUsers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loadingPanel, setLoadingPanel] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [userActionError, setUserActionError] = useState('');
  const [assigningProject, setAssigningProject] = useState(false);
  const [allocatedAmountInput, setAllocatedAmountInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [savingAllocatedAmount, setSavingAllocatedAmount] = useState(false);

  useEffect(() => {
    fetchData();
  }, [user]);

  useTabRefresh('/imprests', () => fetchData(true));

  const fetchData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError('');

      if (canViewAllImprests()) {
        const imprestsRes = await imprestService.getAdminSummary();
        const adminImprests = (imprestsRes.data.response || []).map(imp => ({
          id: imp.id,
          name: imp.imprestName,
          amount: imp.allocated,
          usedAmount: imp.usedAmount,
          source: imp.source || 'company imprest',
          createdAt: imp.createdAt,
          assignedTo: imp.assignedTo || [],
          projectName: imp.projectName || imp.project?.name || null,
          projectId: imp.projectId || imp.project?.id || null,
          proposalId: imp.proposal_id || null,
        }));
        setImprests(adminImprests);
      } else {
        const response = await imprestService.getByUser(user.id);
        const staffImprests = (response.data.response || []).map(imp => ({
          id: imp.id,
          name: imp.name,
          amount: imp.amount,
          usedAmount: imp.totalTransactionPrice || 0,
          source: imp.source,
          closedStatus_Flag: imp.closedStatus_Flag,
          createdAt: imp.createdAt,
          projectName: imp.projectName || imp.project?.name || null,
          projectId: imp.projectId || imp.project?.id || null,
          proposalId: imp.proposal_id || null,
        }));
        setImprests(staffImprests);
      }
    } catch (err) {
      setError('Failed to load imprests. Please try again.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // ── Images panel ──────────────────────────────────────────
  const handleCardClick = async (imprest) => {
    if (selectedImprest?.id === imprest.id) {
      setSelectedImprest(null);
      setImprestImages([]);
      setImprestTransactions([]);
      setActiveTab('attachments');
      return;
    }
    setSelectedImprest(imprest);
    setActiveTab('attachments');
    setImprestImages([]);
    setImprestTransactions([]);
    setLoadingImages(true);
    try {
      const res = await imageService.getImageCount(imprest.id);
      setImprestImages(res.data.imageNames || []);
    } catch (err) {
      console.error('Failed to load images:', err);
    } finally {
      setLoadingImages(false);
    }
  };

  const handleTabChange = async (tab, imprest) => {
    setActiveTab(tab);
    if (tab === 'transactions' && imprestTransactions.length === 0) {
      setLoadingTransactions(true);
      try {
        const res = await transactionService.getByImprest(imprest.id);
        const rows = res.data?.transactions?.rows || [];
        setImprestTransactions(rows);
      } catch (err) {
        console.error('Failed to load transactions:', err);
      } finally {
        setLoadingTransactions(false);
      }
    }
  };

  const closeImagesPanel = () => {
    setSelectedImprest(null);
    setImprestImages([]);
    setImprestTransactions([]);
    setActiveTab('attachments');
    setLightboxUrl(null);
  };

  // ── Add transaction modal ────────────────────────────────────
  const openAddTxn = () => {
    setAddTxnForm(EMPTY_ADD_TXN_FORM);
    setAddTxnFile(null);
    setAddTxnError('');
    setAddTxnOpen(true);
  };

  const closeAddTxn = () => {
    if (addTxnSaving) return;
    setAddTxnOpen(false);
    setAddTxnForm(EMPTY_ADD_TXN_FORM);
    setAddTxnFile(null);
    setAddTxnError('');
  };

  const submitAddTxn = async () => {
    const { item, quantity, unitPrice, vat_charged } = addTxnForm;
    if (!item.trim() || !quantity || !unitPrice) {
      setAddTxnError('Item, quantity and unit price are required.');
      return;
    }
    setAddTxnSaving(true);
    setAddTxnError('');
    try {
      const fd = new FormData();
      fd.append('item', item.trim());
      fd.append('quantity', quantity);
      fd.append('unitPrice', unitPrice);
      fd.append('vat_charged', vat_charged || '0');
      fd.append('user_id', user.id);
      if (addTxnFile) fd.append('file', addTxnFile);

      const res = await transactionService.createForImprest(selectedImprest.id, fd);
      const created = res.data?.transaction;
      if (created) {
        setImprestTransactions(prev => [created, ...prev]);
        const price = parseFloat(created.price) || 0;
        setImprests(prev => prev.map(i => i.id === selectedImprest.id
          ? { ...i, usedAmount: (parseFloat(i.usedAmount) || 0) + price }
          : i
        ));
        setSelectedImprest(prev => prev
          ? { ...prev, usedAmount: (parseFloat(prev.usedAmount) || 0) + price }
          : prev
        );
      }
      setAddTxnOpen(false);
      setAddTxnForm(EMPTY_ADD_TXN_FORM);
      setAddTxnFile(null);
    } catch (err) {
      console.error('Failed to add transaction:', err);
      setAddTxnError(err.response?.data?.response || 'Failed to add transaction. Please try again.');
    } finally {
      setAddTxnSaving(false);
    }
  };

  // ── Slide-in admin panel ───────────────────────────────────
  const openPanel = async (e, imprest) => {
    e.stopPropagation();
    setPanelImprest(imprest);
    setSelectedUserId('');
    setSelectedProjectId('');
    setUserActionError('');
    setAllocatedAmountInput(String(imprest.amount || ''));
    setNameInput(imprest.name || '');
    setLoadingPanel(true);
    try {
      const [usersRes, projectsRes] = await Promise.all([
        userService.getUsers(user.id),
        projectService.getAll(),
      ]);
      setAllUsers(usersRes.data.response || []);
      setProjects(projectsRes.data.projects || []);
    } catch (err) {
      console.error('Failed to load panel data:', err);
    } finally {
      setLoadingPanel(false);
    }
  };

  const closePanel = () => {
    setPanelImprest(null);
    setSelectedUserId('');
    setSelectedProjectId('');
    setUserActionError('');
    setAllocatedAmountInput('');
    setNameInput('');
  };

  const handleRename = async () => {
    const newName = nameInput.trim();
    if (!newName) {
      setUserActionError('Enter a name.');
      return;
    }
    setSavingName(true);
    setUserActionError('');
    try {
      const res = await imprestService.rename(panelImprest.id, newName);
      const saved = res.data?.name || newName;
      const updated = { ...panelImprest, name: saved };
      setPanelImprest(updated);
      setNameInput(saved);
      setImprests(prev => prev.map(i => i.id === updated.id ? { ...i, name: saved } : i));
      if (selectedImprest?.id === updated.id) setSelectedImprest(prev => ({ ...prev, name: saved }));
    } catch (err) {
      setUserActionError(err.response?.data?.response || 'Failed to rename imprest.');
    } finally {
      setSavingName(false);
    }
  };

  const handleUpdateAllocatedAmount = async () => {
    const newAmount = parseFloat(allocatedAmountInput);
    if (isNaN(newAmount) || newAmount <= 0) {
      setUserActionError('Enter a valid positive amount.');
      return;
    }
    setSavingAllocatedAmount(true);
    setUserActionError('');
    try {
      await imprestService.updateAmount(panelImprest.id, newAmount);
      const updated = { ...panelImprest, amount: newAmount };
      setPanelImprest(updated);
      setImprests(prev => prev.map(i => i.id === updated.id ? updated : i));
      if (selectedImprest?.id === updated.id) setSelectedImprest(updated);
    } catch (err) {
      setUserActionError(err.response?.data?.response || 'Failed to update allocated amount.');
    } finally {
      setSavingAllocatedAmount(false);
    }
  };

  const handleAssignProject = async () => {
    if (!selectedProjectId) return;
    setAssigningProject(true);
    try {
      await projectService.assignImprest(panelImprest.id, selectedProjectId);
      const project = projects.find(p => p.id === selectedProjectId);
      const updated = { ...panelImprest, projectId: project.id, projectName: project.name };
      setPanelImprest(updated);
      setImprests(prev => prev.map(i => i.id === updated.id ? updated : i));
      setSelectedProjectId('');
    } catch (err) {
      setUserActionError(err.response?.data?.message || 'Failed to assign project');
    } finally {
      setAssigningProject(false);
    }
  };

  const handleAssignUser = async () => {
    if (!selectedUserId) return;
    setUserActionError('');
    try {
      await imprestService.assignUser(panelImprest.id, selectedUserId);
      const newUser = allUsers.find(u => u.id === selectedUserId);
      const updated = {
        ...panelImprest,
        assignedTo: [...(panelImprest.assignedTo || []), newUser],
      };
      setPanelImprest(updated);
      setImprests(prev => prev.map(i => i.id === updated.id ? updated : i));
      setSelectedUserId('');
    } catch (err) {
      setUserActionError(err.response?.data?.response || 'Failed to assign user');
    }
  };

  const handleRemoveUser = async (targetUserId) => {
    setUserActionError('');
    try {
      await imprestService.removeUser(panelImprest.id, targetUserId);
      const updated = {
        ...panelImprest,
        assignedTo: panelImprest.assignedTo.filter(u => u.id !== targetUserId),
      };
      setPanelImprest(updated);
      setImprests(prev => prev.map(i => i.id === updated.id ? updated : i));
    } catch (err) {
      setUserActionError(err.response?.data?.response || 'Failed to remove user');
    }
  };

  // ── Proposal modal ─────────────────────────────────────────
  const handleViewProposal = async (e, proposalId) => {
    e.stopPropagation();
    setLoadingProposal(true);
    setProposalModal({ loading: true });
    try {
      const res = await proposalService.getById(proposalId);
      const p = res.data.proposal || res.data;
      setProposalModal(p);
    } catch (err) {
      console.error('Failed to load proposal:', err);
      setProposalModal(null);
    } finally {
      setLoadingProposal(false);
    }
  };

  // ── Helpers ────────────────────────────────────────────────
  const formatCurrency = (amount) =>
    new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' }).format(amount || 0);

  const formatDate = (dateString) =>
    new Date(dateString).toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: 'numeric' });

  const calculateBalance = (imprest) =>
    (parseFloat(imprest.amount) || 0) - (parseFloat(imprest.usedAmount) || 0);

  const getStatusClass = (imprest) => {
    const balance = calculateBalance(imprest);
    if (imprest.closedStatus_Flag) return 'closed';
    if (balance <= 0) return 'depleted';
    if (balance < imprest.amount * 0.2) return 'low';
    return 'active';
  };

  const isPdf = (url) => url?.toLowerCase().endsWith('.pdf');

  if (loading) {
    return (
      <div className="loading-container">
        <div className="spinner"></div>
        <p>Loading...</p>
      </div>
    );
  }

  const unassignedUsers = allUsers.filter(
    u => !(panelImprest?.assignedTo || []).some(a => a.id === u.id)
  );
  const availableProjects = projects.filter(p => p.id !== panelImprest?.projectId);

  const q = search.toLowerCase();
  const filtered = [...imprests]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .filter(imp => {
      if (
        imp.name.toLowerCase().includes(q) === false &&
        (imp.source || '').toLowerCase().includes(q) === false &&
        (imp.projectName || '').toLowerCase().includes(q) === false &&
        (imp.assignedTo || []).some(u => u.name.toLowerCase().includes(q)) === false
      ) return false;
      const created = new Date(imp.createdAt);
      if (dateFrom && created < new Date(dateFrom)) return false;
      if (dateTo && created > new Date(dateTo + 'T23:59:59')) return false;
      return true;
    });

  const hasDateFilter = dateFrom || dateTo;

  return (
    <>
      <div className="imprests-page">
        <div className="page-header">
          <div>
            <h1>Imprest Accounts</h1>
            <p>Click a card to view attachments</p>
          </div>
          <div className="imprest-filters">
            <input
              type="text"
              className="imprest-search-input"
              placeholder="Search imprests..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <div className="imprest-date-filters">
              <div className="imprest-date-group">
                <label>From</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={e => setDateFrom(e.target.value)}
                />
              </div>
              <div className="imprest-date-group">
                <label>To</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={e => setDateTo(e.target.value)}
                />
              </div>
              {hasDateFilter && (
                <button
                  className="imprest-clear-dates"
                  onClick={() => { setDateFrom(''); setDateTo(''); }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <div className={`imprests-layout ${selectedImprest ? 'split' : ''}`}>
          {/* ── Cards ── */}
          <div className="imprests-left">
            <div className="imprests-grid">
              {imprests.length === 0 ? (
                <div className="no-data-card"><p>No imprest accounts found.</p></div>
              ) : filtered.length === 0 ? (
                <div className="no-data-card"><p>No imprests match your search.</p></div>
              ) : filtered.map((imprest) => (
                <div
                  key={imprest.id}
                  className={`imprest-card ${getStatusClass(imprest)} clickable ${selectedImprest?.id === imprest.id ? 'panel-selected' : ''}`}
                  onClick={() => handleCardClick(imprest)}
                >
                  <div className="card-header">
                    <div>
                      <h3>{imprest.name}</h3>
                      <div className="card-meta">
                        <span className="card-date">{formatDate(imprest.createdAt)}</span>
                        {imprest.assignedTo && imprest.assignedTo.length > 0 && (
                          <span className="card-assignee">
                            {imprest.assignedTo.map(u => u.name).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="card-header-right">
                      <span className={`status-badge ${getStatusClass(imprest)}`}>
                        {imprest.closedStatus_Flag ? 'Closed' : 'Active'}
                      </span>
                      {isSuperAdmin() && (
                        <button
                          className="hamburger-btn"
                          onClick={(e) => openPanel(e, imprest)}
                          title="Manage imprest"
                        >
                          &#9776;
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="card-body">
                    <div className="imprest-card-tags">
                      <div className="source-tag">{imprest.source}</div>
                      {imprest.projectName ? (
                        <div className="project-tag">📁 {imprest.projectName}</div>
                      ) : (
                        <div className="project-tag unassigned">No project</div>
                      )}
                    </div>

                    <div className="amounts-grid">
                      <div className="amount-item">
                        <span className="label">Allocated</span>
                        <span className="value credit">{formatCurrency(imprest.amount)}</span>
                      </div>
                      <div className="amount-item">
                        <span className="label">Used</span>
                        <span className="value debit">{formatCurrency(imprest.usedAmount)}</span>
                      </div>
                      <div className="amount-item full-width">
                        <span className="label">Balance</span>
                        <span className={`value ${calculateBalance(imprest) >= 0 ? 'positive' : 'negative'}`}>
                          {formatCurrency(calculateBalance(imprest))}
                        </span>
                      </div>
                    </div>

                    <div className="progress-bar">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.min(((imprest.usedAmount || 0) / imprest.amount) * 100, 100)}%` }}
                      />
                    </div>
                    <span className="progress-label">
                      {Math.round(((imprest.usedAmount || 0) / imprest.amount) * 100)}% utilized
                    </span>
                  </div>

                  <div className="card-footer">
                    <span className="date">Created: {formatDate(imprest.createdAt)}</span>
                    {imprest.proposalId && (
                      <button
                        className="proposal-link-btn"
                        onClick={(e) => handleViewProposal(e, imprest.proposalId)}
                        title="View linked proposal"
                      >
                        View Proposal
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ── Detail panel ── */}
          {selectedImprest && (
            <div className="imprests-images-panel">
              <div className="iip-header">
                <div>
                  <h2>{selectedImprest.name}</h2>
                  <p>{formatCurrency(selectedImprest.amount)} allocated</p>
                </div>
                <button className="iip-close-btn" onClick={closeImagesPanel}>×</button>
              </div>

              <div className="iip-tabs">
                <button
                  className={`iip-tab${activeTab === 'attachments' ? ' active' : ''}`}
                  onClick={() => handleTabChange('attachments', selectedImprest)}
                >
                  Attachments
                </button>
                <button
                  className={`iip-tab${activeTab === 'transactions' ? ' active' : ''}`}
                  onClick={() => handleTabChange('transactions', selectedImprest)}
                >
                  Transactions
                </button>
                {activeTab === 'transactions' && canCreateTransactions() && (
                  <button
                    className="iip-add-txn-btn"
                    onClick={openAddTxn}
                    title="Add transaction"
                  >
                    +
                  </button>
                )}
              </div>

              {activeTab === 'attachments' && (
                loadingImages ? (
                  <div className="iip-loading"><div className="spinner"></div></div>
                ) : imprestImages.length === 0 ? (
                  <div className="iip-empty"><p>No attachments found for this imprest.</p></div>
                ) : (
                  <div className="iip-grid">
                    {imprestImages.map((img) => {
                      const url = imageService.getImageUrl(img.url);
                      return (
                        <div key={img.id} className="iip-thumb" onClick={() => setLightboxUrl(url)}>
                          {isPdf(img.url) ? (
                            <div className="iip-pdf-thumb">
                              <span className="iip-pdf-icon">PDF</span>
                              <span className="iip-pdf-name">{img.url.split('/').pop()}</span>
                            </div>
                          ) : (
                            <img src={url} alt={img.url.split('/').pop()} loading="lazy" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              {activeTab === 'transactions' && (
                loadingTransactions ? (
                  <div className="iip-loading"><div className="spinner"></div></div>
                ) : imprestTransactions.length === 0 ? (
                  <div className="iip-empty"><p>No transactions recorded for this imprest.</p></div>
                ) : (
                  <div className="iip-txn-list">
                    {imprestTransactions.map((txn) => (
                      <div key={txn.id} className="iip-txn-item">
                        <div className="iip-txn-main">
                          <span className="iip-txn-name">{txn.item}</span>
                          <span className="iip-txn-amount">{formatCurrency(txn.price)}</span>
                        </div>
                        <div className="iip-txn-meta">
                          <span>{formatDate(txn.createdAt)}</span>
                          {txn.User?.name && <span>by {txn.User.name}</span>}
                          {(txn.categories || []).length > 0 && (
                            <span className="iip-txn-cats">
                              {txn.categories.map(c => c.cat_name).join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Lightbox ── */}
      {lightboxUrl && (
        <div className="lightbox-overlay" onClick={() => setLightboxUrl(null)}>
          <button className="lightbox-close">×</button>
          {isPdf(lightboxUrl) ? (
            <iframe
              src={lightboxUrl}
              className="lightbox-pdf"
              onClick={e => e.stopPropagation()}
              title="Document preview"
            />
          ) : (
            <img
              src={lightboxUrl}
              className="lightbox-img"
              onClick={e => e.stopPropagation()}
              alt="Attachment"
            />
          )}
        </div>
      )}

      {/* ── Slide-in admin panel ── */}
      {panelImprest && (
        <div className="imprest-panel-overlay" onClick={closePanel} />
      )}
      <div className={`imprest-panel ${panelImprest ? 'open' : ''}`}>
        {panelImprest && (
          <>
            <div className="ip-header">
              <div>
                <h3 className="ip-title">{panelImprest.name}</h3>
                <span className="ip-sub">{panelImprest.source}</span>
              </div>
              <button className="ip-close-btn" onClick={closePanel}>×</button>
            </div>

            {userActionError && <div className="ip-error">{userActionError}</div>}

            {loadingPanel ? (
              <div className="ip-loading"><div className="spinner"></div></div>
            ) : (
              <div className="ip-body">
                {/* Name Section */}
                <div className="ip-section">
                  <p className="ip-section-label">Name</p>
                  <div className="ip-row">
                    <input
                      type="text"
                      className="iu-select"
                      maxLength={255}
                      value={nameInput}
                      onChange={e => setNameInput(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleRename()}
                      placeholder="Imprest name"
                    />
                    <button
                      className="iu-add-btn"
                      onClick={handleRename}
                      disabled={savingName || !nameInput.trim() || nameInput.trim() === panelImprest.name}
                    >
                      {savingName ? '...' : 'Save'}
                    </button>
                  </div>
                </div>

                {/* Allocated Amount Section */}
                <div className="ip-section">
                  <p className="ip-section-label">Allocated Amount</p>
                  <p className="ip-field-label">Current: {formatCurrency(panelImprest.amount)}</p>
                  <div className="ip-row">
                    <input
                      type="number"
                      className="iu-select"
                      min="1"
                      step="0.01"
                      value={allocatedAmountInput}
                      onChange={e => setAllocatedAmountInput(e.target.value)}
                      placeholder="New amount (KES)"
                    />
                    <button
                      className="iu-add-btn"
                      onClick={handleUpdateAllocatedAmount}
                      disabled={savingAllocatedAmount || allocatedAmountInput === String(panelImprest.amount)}
                    >
                      {savingAllocatedAmount ? '...' : 'Save'}
                    </button>
                  </div>
                </div>

                {/* Project Section */}
                <div className="ip-section">
                  <p className="ip-section-label">Project</p>
                  <div className="ip-current-project">
                    {panelImprest.projectName ? (
                      <span className="project-tag">📁 {panelImprest.projectName}</span>
                    ) : (
                      <span className="project-tag unassigned">No project assigned</span>
                    )}
                  </div>
                  <p className="ip-field-label">
                    {panelImprest.projectName ? 'Change project' : 'Assign to project'}
                  </p>
                  <div className="ip-row">
                    <select
                      className="iu-select"
                      value={selectedProjectId}
                      onChange={e => setSelectedProjectId(e.target.value)}
                    >
                      <option value="">Select a project...</option>
                      {availableProjects.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    <button
                      className="iu-add-btn"
                      onClick={handleAssignProject}
                      disabled={!selectedProjectId || assigningProject}
                    >
                      {assigningProject ? '...' : 'Save'}
                    </button>
                  </div>
                </div>

                {/* Users Section */}
                <div className="ip-section">
                  <p className="ip-section-label">Assigned Users</p>
                  {(panelImprest.assignedTo || []).length === 0 ? (
                    <p className="iu-empty">No users assigned.</p>
                  ) : (
                    <ul className="iu-user-list">
                      {panelImprest.assignedTo.map(u => (
                        <li key={u.id} className="iu-user-item">
                          <div className="iu-user-avatar">{u.name?.charAt(0).toUpperCase()}</div>
                          <div className="iu-user-info">
                            <span className="iu-user-name">{u.name}</span>
                            <span className="iu-user-phone">{u.phone}</span>
                          </div>
                          <button className="iu-remove-btn" onClick={() => handleRemoveUser(u.id)}>
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <p className="ip-field-label" style={{ marginTop: '16px' }}>Add user</p>
                  {unassignedUsers.length === 0 ? (
                    <p className="iu-empty">All users are already assigned.</p>
                  ) : (
                    <div className="ip-row">
                      <select
                        className="iu-select"
                        value={selectedUserId}
                        onChange={e => setSelectedUserId(e.target.value)}
                      >
                        <option value="">Select a user...</option>
                        {unassignedUsers.map(u => (
                          <option key={u.id} value={u.id}>
                            {u.name} — {u.designation_tbl?.name || ''}
                          </option>
                        ))}
                      </select>
                      <button
                        className="iu-add-btn"
                        onClick={handleAssignUser}
                        disabled={!selectedUserId}
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Proposal Modal ── */}
      {proposalModal && (
        <div className="proposal-modal-overlay" onClick={() => setProposalModal(null)}>
          <div className="proposal-modal" onClick={e => e.stopPropagation()}>
            <div className="pm-header">
              <div>
                <h3>{proposalModal.name || 'Proposal'}</h3>
                {proposalModal.status && (
                  <span className={`status-badge ${proposalModal.status}`}>{proposalModal.status}</span>
                )}
              </div>
              <button className="pm-close-btn" onClick={() => setProposalModal(null)}>×</button>
            </div>

            {loadingProposal || proposalModal.loading ? (
              <div className="pm-loading"><div className="spinner"></div></div>
            ) : (
              <div className="pm-body">
                <div className="pm-meta">
                  {proposalModal.user && <span>Created by: <strong>{proposalModal.user.name}</strong></span>}
                  {proposalModal.project && <span>Project: <strong>{proposalModal.project.name}</strong></span>}
                  {proposalModal.total != null && (
                    <span>Total: <strong>{formatCurrency(proposalModal.total)}</strong></span>
                  )}
                </div>

                <p className="pm-section-label">Proposed Items</p>
                {(proposalModal.item_proposeds || []).length === 0 ? (
                  <p className="pm-empty">No items listed in this proposal.</p>
                ) : (
                  <table className="pm-items-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Qty</th>
                        <th>Unit Price</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(proposalModal.item_proposeds || []).map((item, i) => (
                        <tr key={item.id || i}>
                          <td>{item.item}</td>
                          <td>{item.quantity}</td>
                          <td>{formatCurrency(item.total_price)}</td>
                          <td>{formatCurrency(item.total_price * item.quantity)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={3}><strong>Total</strong></td>
                        <td><strong>{formatCurrency(proposalModal.total)}</strong></td>
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Add Transaction Modal ── */}
      {addTxnOpen && selectedImprest && (
        <div className="atx-modal-overlay" onClick={closeAddTxn}>
          <div className="atx-modal" onClick={e => e.stopPropagation()}>
            <div className="atx-modal-header">
              <div>
                <h3>Add Transaction</h3>
                <p className="atx-modal-subtitle">{selectedImprest.name}</p>
              </div>
              <button className="atx-close-btn" onClick={closeAddTxn} disabled={addTxnSaving}>×</button>
            </div>

            <div className="atx-form">
              <div className="atx-field">
                <label>Item / Description</label>
                <input
                  type="text"
                  value={addTxnForm.item}
                  onChange={e => setAddTxnForm(f => ({ ...f, item: e.target.value }))}
                />
                <span className="atx-field-hint">
                  For money spent outside the system. Saved as “MANUAL_{addTxnForm.item.trim() || 'item'}” to mark it as a manual entry.
                </span>
              </div>
              <div className="atx-field-row">
                <div className="atx-field">
                  <label>Quantity</label>
                  <input
                    type="number" min="1" step="1"
                    value={addTxnForm.quantity}
                    onChange={e => setAddTxnForm(f => ({ ...f, quantity: e.target.value }))}
                  />
                </div>
                <div className="atx-field">
                  <label>Unit Price (KES)</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={addTxnForm.unitPrice}
                    onChange={e => setAddTxnForm(f => ({ ...f, unitPrice: e.target.value }))}
                  />
                </div>
              </div>
              <div className="atx-field">
                <label>VAT (KES)</label>
                <input
                  type="number" min="0" step="0.01"
                  value={addTxnForm.vat_charged}
                  onChange={e => setAddTxnForm(f => ({ ...f, vat_charged: e.target.value }))}
                />
              </div>

              <div className="atx-field">
                <label>Receipt (optional)</label>
                <label className={`atx-dropzone${addTxnFile ? ' has-file' : ''}`}>
                  <span className="atx-dropzone-icon">🧾</span>
                  <span className="atx-dropzone-main">
                    {addTxnFile ? addTxnFile.name : 'Click to attach a receipt'}
                  </span>
                  <span className="atx-dropzone-hint">PNG, JPG or PDF · optional</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,.pdf,application/pdf"
                    onChange={e => setAddTxnFile(e.target.files[0] || null)}
                  />
                </label>
              </div>

              {addTxnError && <p className="atx-error">{addTxnError}</p>}

              <div className="atx-actions">
                <button className="atx-cancel-btn" onClick={closeAddTxn} disabled={addTxnSaving}>
                  Cancel
                </button>
                <button className="atx-save-btn" onClick={submitAddTxn} disabled={addTxnSaving}>
                  {addTxnSaving ? 'Adding…' : 'Add Transaction'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Imprests;
