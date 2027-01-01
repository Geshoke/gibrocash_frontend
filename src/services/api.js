import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;
const PAYBILL_BASE_URL = import.meta.env.VITE_PAYBILL_URL;

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle auth errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 403) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// Auth endpoints
export const authService = {
  login: (phoneNo, password) => api.post('/login', { phoneNo, password }),
};

// User endpoints
export const userService = {
  getUsers: (userID) => api.get(`/getUsers/${userID}`),
  getById: (id) => api.get(`/users/${id}`),
  createUser: (userData) => api.post('/create_user', userData),
  togglePayout: (id, payout) => api.patch(`/users/${id}/payout`, { payout }),
  toggleSuperAdmin: (id, super_admin) => api.patch(`/users/${id}/super-admin`, { super_admin }),
  toggleViewAllImprests: (id, view_all_imprests) => api.patch(`/users/${id}/view-all-imprests`, { view_all_imprests }),
  toggleEditTransactions: (id, edit_transactions) => api.patch(`/users/${id}/edit-transactions`, { edit_transactions }),
  toggleCreateInvoices: (id, create_invoices) => api.patch(`/users/${id}/create-invoices`, { create_invoices }),
  toggleMoveTransactions: (id, move_transactions) => api.patch(`/users/${id}/move-transactions`, { move_transactions }),
  toggleProjectComments: (id, project_comments) => api.patch(`/users/${id}/project-comments`, { project_comments }),
  toggleCreateTransactions: (id, create_transactions) => api.patch(`/users/${id}/create-transactions`, { create_transactions }),
  toggleEditContacts: (id, edit_contacts) => api.patch(`/users/${id}/edit-contacts`, { edit_contacts }),
  toggleManageProjects: (id, manage_projects) => api.patch(`/users/${id}/manage-projects`, { manage_projects }),
  toggleManageSupplierInvoices: (id, manage_supplier_invoices) => api.patch(`/users/${id}/manage-supplier-invoices`, { manage_supplier_invoices }),
  toggleViewSupplierInvoices: (id, view_supplier_invoices) => api.patch(`/users/${id}/view-supplier-invoices`, { view_supplier_invoices }),
  toggleDeleteReceipts: (id, delete_receipts) => api.patch(`/users/${id}/delete-receipts`, { delete_receipts }),
  toggleDeleteSavedPayouts: (id, delete_saved_payouts) => api.patch(`/users/${id}/delete-saved-payouts`, { delete_saved_payouts }),
  toggleCreateImprests: (id, create_imprests) => api.patch(`/users/${id}/create-imprests`, { create_imprests }),
  toggleViewClientPayments: (id, view_client_payments) => api.patch(`/users/${id}/view-client-payments`, { view_client_payments }),
  toggleRecordClientPayments: (id, record_client_payments) => api.patch(`/users/${id}/record-client-payments`, { record_client_payments }),
  toggleDeleteClientPayments: (id, delete_client_payments) => api.patch(`/users/${id}/delete-client-payments`, { delete_client_payments }),
  toggleViewStore: (id, view_store) => api.patch(`/users/${id}/view-store`, { view_store }),
  toggleEditStore: (id, edit_store) => api.patch(`/users/${id}/edit-store`, { edit_store }),
  toggleViewProposals: (id, view_proposals) => api.patch(`/users/${id}/view-proposals`, { view_proposals }),
  toggleEditProposalStatus: (id, edit_proposal_status) => api.patch(`/users/${id}/edit-proposal-status`, { edit_proposal_status }),
  toggleViewReports: (id, view_reports) => api.patch(`/users/${id}/view-reports`, { view_reports }),
  toggleDirectorTransactions: (id, director_transactions) => api.patch(`/users/${id}/director-transactions`, { director_transactions }),
  // Save several access switches at once: { field: boolean, ... }
  updatePermissions: (id, permissions) => api.patch(`/users/${id}/permissions`, { permissions }),
};

// Payout recipient directory endpoints
export const recipientService = {
  getAll: () => api.get('/payout-contacts'),
  create: (data) => api.post('/payout-contacts', data),
  update: (id, data) => api.patch(`/payout-contacts/${id}`, data),
  delete: (id) => api.delete(`/payout-contacts/${id}`),
};

// Saved payouts — payout forms held for later instead of being transacted.
// claim → (PIN flow) → submit → resolve; release gives up a claim; delete discards (soft).
export const savedPayoutService = {
  getAll: () => api.get('/saved-payouts'),
  create: (data) => api.post('/saved-payouts', data),
  update: (id, data) => api.patch(`/saved-payouts/${id}`, data),
  claim: (id) => api.post(`/saved-payouts/${id}/claim`),
  release: (id) => api.post(`/saved-payouts/${id}/release`),
  submit: (id, originator_conversation_id) => api.post(`/saved-payouts/${id}/submit`, { originator_conversation_id }),
  resolve: (id, outcome, originator_conversation_id) => api.post(`/saved-payouts/${id}/resolve`, { outcome, originator_conversation_id }),
  discard: (id) => api.delete(`/saved-payouts/${id}`),
};

// Imprest endpoints
export const imprestService = {
  getByUser: (userID) => api.get(`/getImprests/${userID}`),
  getAllNames: () => api.get('/imprests/all-names'),
  getAdminSummary: () => api.get('/adminAllImprestSummation'),
  getAdminTotals: () => api.get('/adminSummaries'),
  updateAmount: (id, amount) => api.patch(`/imprests/${id}/amount`, { amount }),
  rename: (id, name) => api.patch(`/imprests/${id}/name`, { name }),
  assignUser: (imprestId, userId) => api.post(`/imprests/${imprestId}/users`, { userId }),
  removeUser: (imprestId, userId) => api.delete(`/imprests/${imprestId}/users/${userId}`),
  findOrCreateExpenses: (data) => api.post('/imprests/expenses', data),
};

// Transaction endpoints
export const transactionService = {
  create: (data) => api.post('/create_transaction', data),
  // Transactions recorded against one M-Pesa payment — a batch payout's line items (needs payout)
  getById: (id) => api.get(`/transactions/${id}`),
  getByMpesaCode: (code) => api.get(`/transactions/by-mpesa/${encodeURIComponent(code)}`),
  getAll: (userId, page = 1, limit = 50, filters = {}) =>
    api.get('/transactions', {
      params: {
        ...(userId              ? { user_id:     userId              } : {}),
        ...(filters.search      ? { search:      filters.search      } : {}),
        ...(filters.from_date   ? { from_date:   filters.from_date   } : {}),
        ...(filters.to_date     ? { to_date:     filters.to_date     } : {}),
        ...(filters.category_id ? { category_id: filters.category_id } : {}),
        page,
        limit,
      },
    }),
  getByImprest: (imprestID) => api.get(`/imprestAccount_trnsctns/${imprestID}`),
  createForImprest: (imprestId, formData) => api.post(`/imprests/${imprestId}/transactions`, formData, {
    headers: { 'Content-Type': undefined },
  }),
  delete: (transactionID) => api.delete(`/create_transaction/${transactionID}`),
  update: (id, data) => api.patch(`/transactions/${id}`, data),
  move: (id, imprest_id, creditDestinationAllocation) => api.patch(`/transactions/${id}/move`, { imprest_id, creditDestinationAllocation }),
  split: (id, parts) => api.post(`/transactions/${id}/split`, { parts }),
  uploadReceipt: (id, formData) => api.patch(`/transactions/${id}/receipt`, formData, {
    headers: { 'Content-Type': undefined },
  }),
  deleteReceipt: (id) => api.delete(`/transactions/${id}/receipt`),
};

// Category endpoints
export const categoryService = {
  getAll: () => api.get('/categories'),
  create: (cat_name) => api.post('/categories', { cat_name }),
  delete: (id) => api.delete(`/categories/${id}`),
  assignToTransaction: (txnId, category_id) => api.post(`/transactions/${txnId}/categories`, { category_id }),
  removeFromTransaction: (txnId, catId) => api.delete(`/transactions/${txnId}/categories/${catId}`),
};

// Proposal endpoints
export const proposalService = {
  create: (data) => api.post('/imprestProposal', data),
  // { proposalId, status } — needs edit_proposal_status
  updateStatus: (data) => api.patch('/imprestProposal', data),
  getAll: (params) => api.get('/proposals', { params }),
  getById: (id) => api.get(`/proposals/${id}`),
};

// Project endpoints
export const projectService = {
  getAll: () => api.get('/projects'),
  getById: (id) => api.get(`/projects/${id}`),
  create: (data) => api.post('/create_project', data),
  update: (id, data) => api.patch(`/projects/${id}`, data),
  // Body: { name, amount, source, assigneeIds: [userId, ...], proposalId? } — needs create_imprests
  createImprest: (id, data) => api.post(`/projects/${id}/imprests`, data),
  assignImprest: (imprestId, projectId) =>
    api.patch(`/imprest/${imprestId}/assign-project`, { project_id: projectId }),
  getComments: (id) => api.get(`/projects/${id}/comments`),
  addComment: (id, data) => api.post(`/projects/${id}/comments`, data),
  deleteComment: (id, commentId) => api.delete(`/projects/${id}/comments/${commentId}`),
};

// Client payments received for a project — list needs view (implied by add or
// delete), create needs record_client_payments, remove needs delete_client_payments
export const clientPaymentService = {
  list: (projectId) => api.get(`/projects/${projectId}/client-payments`),
  create: (projectId, data) => api.post(`/projects/${projectId}/client-payments`, data),
  remove: (id, reason) => api.post(`/client-payments/${id}/remove`, { reason }),
};

// Company store — viewing needs view_store (or edit_store); changes need edit_store
export const storeService = {
  list: (params) => api.get('/store/items', { params }),
  getById: (id) => api.get(`/store/items/${id}`),
  // Body: { name, item_type, unit?, category?, description?, location?, reorder_level?, opening?: { quantity, unit_cost, date?, note? } }
  create: (data) => api.post('/store/items', data),
  update: (id, data) => api.patch(`/store/items/${id}`, data),
  // Body: { movement_type, quantity, unit_cost? (opening), project_id?, holder_name?, date?, note? }
  recordMovement: (id, data) => api.post(`/store/items/${id}/movements`, data),
  transactionEntries: (transactionId) => api.get(`/transactions/${transactionId}/store-entries`),
  // { has_activity, moved_in, moved_value, issued, issued_value, tools_here, transaction_ids }
  projectSummary: (projectId) => api.get(`/projects/${projectId}/store-summary`),
  // Body: { store_item_id } or { new_item: {...} }, quantity, total_cost?, note?
  moveTransaction: (transactionId, data) => api.post(`/transactions/${transactionId}/move-to-store`, data),
};

// Image endpoints
export const imageService = {
  upload: (formData) => api.post('/upload', formData, {
    headers: { 'Content-Type': undefined },
  }),
  uploadToImprest: (formData) => api.post('/upload_fromImprest', formData, {
    headers: { 'Content-Type': undefined },
  }),
  getImprestImages: (imprestID) => api.get(`/requestImage/${imprestID}`),
  getImageCount: (imprestID) => api.get(`/getImprestImagesCount/${imprestID}`),
  getTransactionImage: (imageID) => api.get(`/TransactionImages/${imageID}`),
  getImageUrl: (imagePath) => `${API_BASE_URL}/gibroFinanceimages/${imagePath}`,
};

// Payroll / B2C endpoints
// Payload shape per employee: { phoneNumber, amount, remarks }
export const payrollService = {
  sendB2C:     (payload)  => api.post('/b2c/send', payload),
  sendBulkB2C: (payloads) => api.post('/b2c/bulk', { payments: payloads }),
};

// Payout PIN flow — talks directly to the paybill backend
const paybillApi = axios.create({
  baseURL: PAYBILL_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

// Forward the same staff login token used against GibroCash_node — the
// paybill server verifies it with the same JWT secret so only an
// authenticated session can request or authorise a payout.
paybillApi.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

export const payoutService = {
  // Called when user clicks Initiate — generates PIN and sends SMS
  // Body: { type, payload, label, amount }
  request: (data) =>
    paybillApi.post('/shortcode_3576329/payouts/request', data),

  // Called when user submits the PIN in the modal
  // Body: { payoutId, pin }
  authorise: (payoutId, pin) =>
    paybillApi.post('/shortcode_3576329/payouts/authorise', { payoutId, pin }),

  // Poll status of a specific B2C payment by originatorConversationId
  checkB2cStatus: (originatorConversationId) =>
    paybillApi.get(`/shortcode_3576329/b2c/payments/status/${originatorConversationId}`),

  // Poll status of a txn_payout on either channel ('b2c' = phone, 'b2b' = till/paybill).
  // Both endpoints return the same shape.
  checkPayoutStatus: (originatorConversationId, channel = 'b2c') =>
    paybillApi.get(`/shortcode_3576329/${channel}/payments/status/${originatorConversationId}`),

  // Fetch persisted B2C payment ledger from DB
  getPayments: () =>
    paybillApi.get('/shortcode_3576329/b2c/payments'),

  // Fetch persisted B2B payment ledger from DB
  getB2bPayments: () =>
    paybillApi.get('/shortcode_3576329/b2b/payments'),

  // Latest working + utility account balance — from the newest of a live balance
  // query and the balance reported on the last B2C payment result
  getBalance: () =>
    paybillApi.get('/shortcode_3576329/balance'),

  // Ask M-Pesa for the current balance (async) → { queryId, status }
  refreshBalance: () =>
    paybillApi.post('/shortcode_3576329/balance/refresh'),

  // Status of a balance query: pending | success | failed | timeout
  getBalanceQuery: (queryId) =>
    paybillApi.get(`/shortcode_3576329/balance/queries/${queryId}`),

  // txn_payout payments that succeeded but whose imprest transaction was never saved
  getUnrecordedTxnPayouts: () =>
    paybillApi.get('/shortcode_3576329/b2c/payments/unrecorded'),

  // Same, for txn_payouts paid to a till/paybill
  getUnrecordedB2bTxnPayouts: () =>
    paybillApi.get('/shortcode_3576329/b2b/payments/unrecorded'),

  // Mark a txn_payout as having its imprest transaction recorded
  markTxnRecorded: (originatorConversationId, channel = 'b2c') =>
    paybillApi.patch(`/shortcode_3576329/${channel}/payments/${originatorConversationId}/txn-recorded`),

  // Link a txn_payout to the GibroCash transaction created for it, so a retry (e.g. if
  // markTxnRecorded itself fails) can attach a receipt instead of creating a duplicate
  setFinanceTransaction: (originatorConversationId, transactionId, channel = 'b2c') =>
    paybillApi.patch(`/shortcode_3576329/${channel}/payments/${originatorConversationId}/finance-transaction`, { transactionId }),
};

// Invoice endpoints
export const invoiceService = {
  create: (data) => api.post('/invoices', data),
  getAll: (params) => api.get('/invoices', { params }),
  getById: (id) => api.get(`/invoices/${id}`),
  update: (id, data) => api.patch(`/invoices/${id}`, data),
  updateStatus: (id, status) => api.patch(`/invoices/${id}/status`, { status }),
  delete: (id) => api.delete(`/invoices/${id}`),
};

// Supplier invoice endpoints (attachments on proposals)
export const supplierInvoiceService = {
  getAll: (params) => api.get('/supplier-invoices', { params }),
  getSummary: (params) => api.get('/supplier-invoices/summary', { params }),
  getById: (id) => api.get(`/supplier-invoices/${id}`),
  create: (formData) => api.post('/supplier-invoices', formData, {
    headers: { 'Content-Type': undefined },
  }),
  update: (id, data) => api.patch(`/supplier-invoices/${id}`, data),
  updateStatus: (id, status, amount_paid) => api.patch(`/supplier-invoices/${id}/status`, { status, ...(amount_paid !== undefined ? { amount_paid } : {}) }),
  delete: (id) => api.delete(`/supplier-invoices/${id}`),
};

// Reports (view_reports; the transactions ones need director_transactions). params: { from?, to? } as YYYY-MM-DD; transactions and spending also take project_id ('none' = no project)
export const reportService = {
  getTransactions: (params) => api.get('/reports/transactions', { params }),
  markExported: (ids, total) => api.post('/reports/transactions/exported', { ids, total }),
  createGroup: (title, ids) => api.post('/reports/transactions/groups', { title, ids }),
  deleteGroup: (id) => api.delete(`/reports/transactions/groups/${id}`),
  setQuickbooks: (ids, in_quickbooks) => api.post('/reports/transactions/quickbooks', { ids, in_quickbooks }),
  getSpending: (params) => api.get('/reports/spending', { params }),
  getProjectPnl: (params) => api.get('/reports/project-pnl', { params }),
  getProjectDetail: (id) => api.get(`/reports/project-pnl/${id}`),
  getImprestStatus: (params) => api.get('/reports/imprest-status', { params }),
};

// Invoice catalog endpoints
export const catalogService = {
  getAll: () => api.get('/invoice-catalog'),
  create: (data) => api.post('/invoice-catalog', data),
  update: (id, data) => api.patch(`/invoice-catalog/${id}`, data),
  delete: (id) => api.delete(`/invoice-catalog/${id}`),
};

export default api;
