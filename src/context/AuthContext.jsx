import { createContext, useContext, useState, useEffect } from 'react';
import { authService, userService } from '../services/api';

const AuthContext = createContext(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const storedUser = localStorage.getItem('user');
    const storedToken = localStorage.getItem('token');

    if (storedUser && storedToken) {
      setUser(JSON.parse(storedUser));
    }
    setLoading(false);
  }, []);

  const login = async (phoneNo, password) => {
    const response = await authService.login(phoneNo, password);
    const userData = response.data;

    // Fetch full profile to get flags not included in login response
    localStorage.setItem('token', userData.token);
    const profileRes = await userService.getById(userData.id);
    const profile = profileRes.data.response;

    const userObj = {
      id: userData.id,
      name: userData.name,
      phone: userData.phone,
      designation: userData.designation,
      payout: userData.payout,
      super_admin: userData.super_admin ?? false,
      view_all_imprests: profile?.view_all_imprests ?? false,
      edit_transactions: profile?.edit_transactions ?? false,
      create_invoices: profile?.create_invoices ?? false,
      move_transactions: profile?.move_transactions ?? false,
      project_comments: profile?.project_comments ?? false,
      create_transactions: profile?.create_transactions ?? false,
      edit_contacts: profile?.edit_contacts ?? false,
      manage_projects: profile?.manage_projects ?? false,
      manage_supplier_invoices: profile?.manage_supplier_invoices ?? false,
      view_supplier_invoices: profile?.view_supplier_invoices ?? false,
      delete_receipts: profile?.delete_receipts ?? false,
      delete_saved_payouts: profile?.delete_saved_payouts ?? false,
      create_imprests: profile?.create_imprests ?? false,
      view_client_payments: profile?.view_client_payments ?? false,
      record_client_payments: profile?.record_client_payments ?? false,
      delete_client_payments: profile?.delete_client_payments ?? false,
      view_store: profile?.view_store ?? false,
      edit_store: profile?.edit_store ?? false,
      view_proposals: profile?.view_proposals ?? false,
      edit_proposal_status: profile?.edit_proposal_status ?? false,
      view_reports: profile?.view_reports ?? false,
      director_transactions: profile?.director_transactions ?? false,
    };

    localStorage.setItem('user', JSON.stringify(userObj));
    setUser(userObj);

    return userData;
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };

  const isAdmin = () => {
    return user?.designation?.toLowerCase() === 'admin';
  };

  const isSuperAdmin = () => {
    return user?.super_admin === true;
  };

  const canPayout = () => {
    return user?.payout === true;
  };

  const canViewAllImprests = () => {
    return isAdmin() || user?.view_all_imprests === true;
  };

  const canEditTransactions = () => {
    return user?.edit_transactions === true;
  };

  const canCreateInvoices = () => {
    return user?.create_invoices === true;
  };

  const canMoveTransactions = () => {
    return user?.move_transactions === true;
  };

  const canViewProjectComments = () => {
    return user?.project_comments === true;
  };

  const canCreateTransactions = () => {
    return user?.create_transactions === true;
  };

  const canEditContacts = () => {
    return user?.edit_contacts === true;
  };

  const canManageProjects = () => {
    return user?.manage_projects === true;
  };

  const canManageSupplierInvoices = () => {
    return user?.manage_supplier_invoices === true;
  };

  const canViewSupplierInvoices = () => {
    return user?.view_supplier_invoices === true || user?.manage_supplier_invoices === true;
  };

  const canDeleteReceipts = () => {
    return user?.delete_receipts === true;
  };

  const canDeleteSavedPayouts = () => {
    return user?.payout === true && user?.delete_saved_payouts === true;
  };

  const canCreateImprests = () => {
    return user?.create_imprests === true;
  };

  // Adding or deleting client payments implies viewing them.
  const canViewClientPayments = () => {
    return user?.view_client_payments === true || user?.record_client_payments === true || user?.delete_client_payments === true;
  };

  const canRecordClientPayments = () => {
    return user?.record_client_payments === true;
  };

  const canDeleteClientPayments = () => {
    return user?.delete_client_payments === true;
  };

  const canViewStore = () => {
    return user?.view_store === true || user?.edit_store === true;
  };

  const canEditStore = () => {
    return user?.edit_store === true;
  };

  // Editing proposal status implies viewing proposals.
  const canViewProposals = () => {
    return user?.view_proposals === true || user?.edit_proposal_status === true;
  };

  const canEditProposalStatus = () => {
    return user?.edit_proposal_status === true;
  };

  const canViewReports = () => {
    return user?.view_reports === true || user?.director_transactions === true;
  };

  const canDirectorTransactions = () => {
    return user?.director_transactions === true;
  };

  const value = {
    user,
    login,
    logout,
    isAdmin,
    isSuperAdmin,
    canPayout,
    canViewAllImprests,
    canEditTransactions,
    canCreateInvoices,
    canMoveTransactions,
    canViewProjectComments,
    canCreateTransactions,
    canEditContacts,
    canManageProjects,
    canManageSupplierInvoices,
    canViewSupplierInvoices,
    canDeleteReceipts,
    canDeleteSavedPayouts,
    canCreateImprests,
    canViewClientPayments,
    canRecordClientPayments,
    canDeleteClientPayments,
    canViewStore,
    canEditStore,
    canViewProposals,
    canEditProposalStatus,
    canViewReports,
    canDirectorTransactions,
    isAuthenticated: !!user,
    loading,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
