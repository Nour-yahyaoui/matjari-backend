// app/admin/page.tsx
// ✅ COMPLETE ADMIN PANEL - Extend + Expire + Reset Password + Change Plan

'use client';

import React, { useState, useEffect, useCallback } from 'react';

interface Store {
  id: string;
  name: string;
  store_code: string;
  plan_type: string;
  expires_at: string;
  is_active: boolean;
  is_primary: boolean;
  owner_name: string;
  phone: string;
  created_at: string;
}

interface PaginationData {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

// ============================================
// ICONS
// ============================================
const Icons = {
  Store: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
    </svg>
  ),
  Search: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  ),
  ChevronLeft: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="15 18 9 12 15 6" />
    </svg>
  ),
  ChevronRight: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  ),
  Calendar: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  ),
  Alert: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
  Star: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  ),
  Logout: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  ),
  Extend: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  ),
  Expire: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  ),
  Plan: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="3" width="20" height="18" rx="2" ry="2" />
      <line x1="2" y1="9" x2="22" y2="9" />
      <line x1="2" y1="15" x2="22" y2="15" />
      <line x1="9" y1="21" x2="9" y2="9" />
      <line x1="15" y1="21" x2="15" y2="9" />
    </svg>
  ),
  Key: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
    </svg>
  ),
  Close: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  Loading: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: 'spin 0.8s linear infinite' }}>
      <line x1="12" y1="2" x2="12" y2="6" />
      <line x1="12" y1="18" x2="12" y2="22" />
      <line x1="4.93" y1="4.93" x2="7.76" y2="7.76" />
      <line x1="16.24" y1="16.24" x2="19.07" y2="19.07" />
      <line x1="2" y1="12" x2="6" y2="12" />
      <line x1="18" y1="12" x2="22" y2="12" />
    </svg>
  ),
};

// ============================================
// SKELETON
// ============================================
const SkeletonRow = () => (
  <tr>
    <td style={styles.skeletonCell}><div style={styles.skeleton}></div></td>
    <td style={styles.skeletonCell}><div style={styles.skeleton}></div></td>
    <td style={styles.skeletonCell}><div style={styles.skeleton}></div></td>
    <td style={styles.skeletonCell}><div style={styles.skeleton}></div></td>
    <td style={styles.skeletonCell}><div style={styles.skeleton}></div></td>
    <td style={styles.skeletonCell}><div style={styles.skeleton}></div></td>
    <td style={styles.skeletonCell}><div style={styles.skeleton}></div></td>
  </tr>
);

// ============================================
// MAIN ADMIN PAGE
// ============================================
export default function AdminPage() {
  // ===== AUTH STATE =====
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState('');
  
  // ===== DATA STATE =====
  const [stores, setStores] = useState<Store[]>([]);
  const [error, setError] = useState('');
  const [selectedStore, setSelectedStore] = useState<Store | null>(null);
  const [extendDays, setExtendDays] = useState(30);
  const [showExtendModal, setShowExtendModal] = useState(false);
  const [showExpireModal, setShowExpireModal] = useState(false);
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);
  const [showChangePlanModal, setShowChangePlanModal] = useState(false);
  const [expireDays, setExpireDays] = useState(1);
  const [newPassword, setNewPassword] = useState('');
  const [selectedPlan, setSelectedPlan] = useState('premium');
  const [updateAll, setUpdateAll] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isExtending, setIsExtending] = useState(false);
  const [isExpiring, setIsExpiring] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isChangingPlan, setIsChangingPlan] = useState(false);
  const [resetPasswordError, setResetPasswordError] = useState('');
  const [resetPasswordSuccess, setResetPasswordSuccess] = useState('');

  // ===== PAGINATION STATE =====
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [pagination, setPagination] = useState<PaginationData>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  });
  const ITEMS_PER_PAGE = 10;

  // ============================================
  // FETCH STORES WITH PAGINATION
  // ============================================
  const fetchStores = useCallback(async (authToken?: string, page = 1, search = '') => {
    const t = authToken || token;
    if (!t) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError('');
    
    try {
      const url = new URL('/api/admin/stores', window.location.origin);
      url.searchParams.set('page', page.toString());
      url.searchParams.set('limit', ITEMS_PER_PAGE.toString());
      if (search) {
        url.searchParams.set('search', search);
      }

      const res = await fetch(url.toString(), {
        headers: { 'Authorization': `Bearer ${t}` },
      });
      
      const data = await res.json();

      if (data.success) {
        setStores(data.stores || []);
        setPagination(data.pagination || {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 0,
          hasNext: false,
          hasPrev: false,
        });
      } else {
        setError(data.error || 'Failed to load stores');
        if (data.error === 'غير مصرح' || data.error === 'Unauthorized') {
          handleLogout();
        }
      }
    } catch (err) {
      setError('Connection failed');
    }
    setIsLoading(false);
  }, [token]);

  // ============================================
  // LOGIN
  // ============================================
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, password }),
      });

      const data = await res.json();

      if (data.success) {
        setToken(data.token);
        setIsAuthenticated(true);
        localStorage.setItem('adminToken', data.token);
        await fetchStores(data.token, 1, '');
      } else {
        setError(data.error || 'Invalid credentials');
      }
    } catch (err) {
      setError('Connection failed');
    }

    setLoading(false);
  };

  // ============================================
  // EXTEND PLAN
  // ============================================
  const handleExtend = async () => {
    if (!selectedStore) return;

    setIsExtending(true);
    try {
      const res = await fetch('/api/admin/extend-plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          store_id: selectedStore.id,
          days: extendDays,
          update_all: updateAll,
        }),
      });

      const data = await res.json();

      if (data.success) {
        const count = data.count || 1;
        alert(`✅ Extended ${count} store${count > 1 ? 's' : ''} by ${extendDays} days`);
        setShowExtendModal(false);
        setSelectedStore(null);
        fetchStores(token, currentPage, searchQuery);
      } else {
        alert(`❌ ${data.error}`);
      }
    } catch (err: any) {
      alert('❌ Error: ' + (err.message || 'Connection failed'));
    }
    setIsExtending(false);
  };

  // ============================================
  // EXPIRE STORE
  // ============================================
  const handleExpire = async () => {
    if (!selectedStore) return;

    setIsExpiring(true);
    try {
      const res = await fetch('/api/admin/expire-store', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          store_id: selectedStore.id,
          days_ago: expireDays,
        }),
      });

      const data = await res.json();

      if (data.success) {
        alert(`✅ Store expired ${expireDays} day(s) ago`);
        setShowExpireModal(false);
        setSelectedStore(null);
        fetchStores(token, currentPage, searchQuery);
      } else {
        alert(`❌ ${data.error}`);
      }
    } catch (err: any) {
      alert('❌ Error: ' + (err.message || 'Connection failed'));
    }
    setIsExpiring(false);
  };

  // ============================================
  // CHANGE PLAN
  // ============================================
  const handleChangePlan = async () => {
    if (!selectedStore) return;

    setIsChangingPlan(true);
    try {
      const res = await fetch('/api/admin/change-plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          store_id: selectedStore.id,
          plan_type: selectedPlan,
        }),
      });

      const data = await res.json();

      if (data.success) {
        alert(`✅ Plan changed from ${data.old_plan} to ${data.new_plan}`);
        setShowChangePlanModal(false);
        setSelectedStore(null);
        fetchStores(token, currentPage, searchQuery);
      } else {
        alert(`❌ ${data.error}`);
      }
    } catch (err: any) {
      alert('❌ Error: ' + (err.message || 'Connection failed'));
    }
    setIsChangingPlan(false);
  };

  // ============================================
  // RESET PASSWORD
  // ============================================
  const handleResetPassword = async () => {
    if (!selectedStore) return;

    if (!newPassword || newPassword.length < 6) {
      setResetPasswordError('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
      return;
    }

    setIsResetting(true);
    setResetPasswordError('');
    setResetPasswordSuccess('');

    try {
      const res = await fetch('/api/admin/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          store_id: selectedStore.id,
          new_password: newPassword,
        }),
      });

      const data = await res.json();

      if (data.success) {
        setResetPasswordSuccess(`✅ تم إعادة تعيين كلمة المرور بنجاح للمدير ${data.manager.full_name}`);
        setTimeout(() => {
          setShowResetPasswordModal(false);
          setNewPassword('');
          setResetPasswordSuccess('');
          setSelectedStore(null);
        }, 2000);
      } else {
        setResetPasswordError(`❌ ${data.error}`);
      }
    } catch (err: any) {
      setResetPasswordError('❌ خطأ في الاتصال');
    }
    setIsResetting(false);
  };

  // ============================================
  // LOGOUT
  // ============================================
  const handleLogout = () => {
    localStorage.removeItem('adminToken');
    setToken('');
    setIsAuthenticated(false);
    setStores([]);
    setPagination({
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
      hasNext: false,
      hasPrev: false,
    });
  };

  // ============================================
  // HANDLE PAGE CHANGE
  // ============================================
  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > pagination.totalPages) return;
    setCurrentPage(newPage);
    fetchStores(token, newPage, searchQuery);
  };

  // ============================================
  // HANDLE SEARCH
  // ============================================
  const handleSearch = (query: string) => {
    setSearchQuery(query);
    setCurrentPage(1);
    fetchStores(token, 1, query);
  };

  // ============================================
  // CHECK AUTH ON LOAD
  // ============================================
  useEffect(() => {
    const savedToken = localStorage.getItem('adminToken');
    if (savedToken) {
      setToken(savedToken);
      setIsAuthenticated(true);
      fetchStores(savedToken, 1, '')
        .finally(() => {
          setIsCheckingAuth(false);
        });
    } else {
      setIsAuthenticated(false);
      setIsCheckingAuth(false);
    }
  }, []);

  // ============================================
  // HELPERS
  // ============================================
  const formatDate = (dateStr: string) => {
    if (!dateStr) return '---';
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const getDaysLeft = (dateStr: string) => {
    if (!dateStr) return 0;
    const expiry = new Date(dateStr);
    const now = new Date();
    return Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  };

  const getStatus = (daysLeft: number) => {
    if (daysLeft < 0) return { label: 'Expired', color: '#EF4444', bg: '#FEF2F2' };
    if (daysLeft <= 7) return { label: `${daysLeft}d`, color: '#F59E0B', bg: '#FFFBEB' };
    return { label: `${daysLeft}d`, color: '#10B981', bg: '#ECFDF5' };
  };

  const getPlanLabel = (plan: string) => {
    const map: Record<string, string> = { trial: 'Trial', basic: 'Basic', medium: 'Medium', premium: 'Premium' };
    return map[plan] || plan;
  };

  const getPlanColor = (plan: string) => {
    const map: Record<string, string> = { trial: '#6B7280', basic: '#8B5CF6', medium: '#F59E0B', premium: '#3B82F6' };
    return map[plan] || '#6B7280';
  };

  // ============================================
  // SHOW LOADING WHILE CHECKING AUTH
  // ============================================
  if (isCheckingAuth) {
    return (
      <div style={styles.container}>
        <div style={styles.loadingContainer}>
          <div style={styles.loadingSpinner}></div>
          <p style={styles.loadingText}>Loading...</p>
        </div>
      </div>
    );
  }

  // ============================================
  // RENDER LOGIN
  // ============================================
  if (!isAuthenticated) {
    return (
      <div style={styles.container}>
        <div style={styles.loginBox}>
          <div style={styles.loginIcon}>📊</div>
          <h1 style={styles.loginTitle}>Admin Panel</h1>
          <p style={styles.loginSub}>Manage store subscriptions</p>
          <form onSubmit={handleLogin}>
            <div style={styles.inputGroup}>
              <label style={styles.inputLabel}>Phone</label>
              <input
                type="text"
                placeholder="+216XXXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                style={styles.input}
              />
            </div>
            <div style={styles.inputGroup}>
              <label style={styles.inputLabel}>Password</label>
              <input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={styles.input}
              />
            </div>
            {error && <p style={styles.error}>{error}</p>}
            <button type="submit" style={styles.loginBtn} disabled={loading}>
              {loading ? 'Loading...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ============================================
  // RENDER ADMIN
  // ============================================
  const expiredCount = stores.filter(s => getDaysLeft(s.expires_at) < 0).length;
  const soonCount = stores.filter(s => getDaysLeft(s.expires_at) <= 7 && getDaysLeft(s.expires_at) >= 0).length;

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <div style={styles.headerLeft}>
          <h1 style={styles.headerTitle}>Stores</h1>
          <span style={styles.headerCount}>{pagination.total}</span>
        </div>
        <button onClick={handleLogout} style={styles.logoutBtn} aria-label="Sign Out">
          <Icons.Logout />
        </button>
      </div>

      {/* Stats */}
      <div style={styles.statsGrid}>
        <div style={styles.statCard}>
          <div style={styles.statIcon}><Icons.Store /></div>
          <div style={styles.statValue}>{pagination.total}</div>
          <div style={styles.statLabel}>Total</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statIcon}><Icons.Alert /></div>
          <div style={{...styles.statValue, color: '#EF4444'}}>{expiredCount}</div>
          <div style={styles.statLabel}>Expired</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statIcon}><Icons.Calendar /></div>
          <div style={{...styles.statValue, color: '#F59E0B'}}>{soonCount}</div>
          <div style={styles.statLabel}>Soon</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statIcon}><Icons.Star /></div>
          <div style={{...styles.statValue, color: '#8B5CF6'}}>{stores.filter(s => s.is_primary).length}</div>
          <div style={styles.statLabel}>Primary</div>
        </div>
      </div>

      {/* Search */}
      <div style={styles.searchContainer}>
        <div style={styles.searchWrapper}>
          <span style={styles.searchIcon}><Icons.Search /></span>
          <input
            type="text"
            placeholder="Search stores..."
            value={searchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            style={styles.searchInput}
          />
          {searchQuery && (
            <button style={styles.searchClear} onClick={() => handleSearch('')}>
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Error Message */}
      {error && (
        <div style={styles.errorBanner}>
          ❌ {error}
        </div>
      )}

      {/* Stores Table */}
      <div style={styles.card}>
        <div style={styles.tableWrapper}>
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Store</th>
                <th style={styles.th}>Plan</th>
                <th style={styles.th}>Status</th>
                <th style={styles.th}>Expires</th>
                <th style={styles.th} colSpan={4}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <>
                  <SkeletonRow /><SkeletonRow /><SkeletonRow /><SkeletonRow /><SkeletonRow />
                </>
              ) : stores.length === 0 ? (
                <tr><td colSpan={8} style={styles.empty}>No stores found</td></tr>
              ) : (
                stores.map((store) => {
                  const days = getDaysLeft(store.expires_at);
                  const status = getStatus(days);
                  const planColor = getPlanColor(store.plan_type);
                  const isExpired = days < 0;
                  const isSoon = days <= 7 && days >= 0;

                  return (
                    <tr key={store.id} style={isExpired ? styles.expiredRow : isSoon ? styles.soonRow : {}}>
                      <td style={styles.td}>
                        <div style={styles.storeInfo}>
                          <div style={styles.storeName}>{store.name}</div>
                          <div style={styles.storeCode}>{store.store_code || '---'}</div>
                          {store.is_primary && <span style={styles.primaryBadge}>⭐</span>}
                        </div>
                      </td>
                      <td style={styles.td}>
                        <span style={{...styles.planBadge, backgroundColor: planColor + '15', color: planColor}}>
                          {getPlanLabel(store.plan_type)}
                        </span>
                      </td>
                      <td style={styles.td}>
                        <span style={{...styles.statusBadge, backgroundColor: status.bg, color: status.color}}>
                          {status.label}
                        </span>
                      </td>
                      <td style={styles.td}>
                        <span style={isExpired ? styles.expiredDate : styles.date}>
                          {formatDate(store.expires_at)}
                        </span>
                      </td>
                      <td style={styles.td}>
                        <div style={styles.actionButtons}>
                          <button style={styles.extendBtn} onClick={() => {
                            setSelectedStore(store);
                            setExtendDays(30);
                            setUpdateAll(false);
                            setShowExtendModal(true);
                          }}>
                            <Icons.Extend />
                          </button>
                          <button style={styles.planBtn} onClick={() => {
                            setSelectedStore(store);
                            setSelectedPlan(store.plan_type || 'premium');
                            setShowChangePlanModal(true);
                          }}>
                            <Icons.Plan />
                          </button>
                          <button style={styles.expireBtn} onClick={() => {
                            setSelectedStore(store);
                            setExpireDays(1);
                            setShowExpireModal(true);
                          }}>
                            <Icons.Expire />
                          </button>
                          <button style={styles.resetPasswordBtn} onClick={() => {
                            setSelectedStore(store);
                            setNewPassword('');
                            setResetPasswordError('');
                            setResetPasswordSuccess('');
                            setShowResetPasswordModal(true);
                          }}>
                            <Icons.Key />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!isLoading && pagination.totalPages > 1 && (
          <div style={styles.pagination}>
            <button
              style={{...styles.pageBtn, opacity: currentPage <= 1 ? 0.4 : 1}}
              onClick={() => handlePageChange(currentPage - 1)}
              disabled={currentPage <= 1}
            >
              <Icons.ChevronLeft />
            </button>
            <span style={styles.pageInfo}>
              {currentPage} / {pagination.totalPages}
            </span>
            <button
              style={{...styles.pageBtn, opacity: currentPage >= pagination.totalPages ? 0.4 : 1}}
              onClick={() => handlePageChange(currentPage + 1)}
              disabled={currentPage >= pagination.totalPages}
            >
              <Icons.ChevronRight />
            </button>
          </div>
        )}
      </div>

      {/* Extend Modal */}
      {showExtendModal && selectedStore && (
        <div style={styles.modalOverlay} onClick={() => setShowExtendModal(false)}>
          <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Extend Subscription</h3>
              <button style={styles.modalClose} onClick={() => setShowExtendModal(false)}>
                <Icons.Close />
              </button>
            </div>
            <div style={styles.modalInfo}>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Store</span>
                <span style={styles.modalInfoValue}>{selectedStore.name}</span>
              </div>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Plan</span>
                <span style={styles.modalInfoValue}>{getPlanLabel(selectedStore.plan_type)}</span>
              </div>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Expires</span>
                <span style={styles.modalInfoValue}>{formatDate(selectedStore.expires_at)}</span>
              </div>
            </div>

            <div style={styles.updateAllContainer}>
              <label style={styles.updateAllLabel}>
                <input type="checkbox" checked={updateAll} onChange={(e) => setUpdateAll(e.target.checked)} style={styles.updateAllCheckbox} />
                <span>Extend all stores for this owner</span>
              </label>
            </div>

            <div style={styles.extendOptions}>
              <button style={styles.extendOptionBtn} onClick={() => setExtendDays(7)}>7d</button>
              <button style={styles.extendOptionBtn} onClick={() => setExtendDays(30)}>30d</button>
              <button style={styles.extendOptionBtn} onClick={() => setExtendDays(60)}>60d</button>
              <button style={styles.extendOptionBtn} onClick={() => setExtendDays(90)}>90d</button>
            </div>

            <div style={styles.extendCustom}>
              <label style={styles.extendCustomLabel}>Custom days</label>
              <input type="number" value={extendDays} onChange={(e) => setExtendDays(parseInt(e.target.value) || 0)} style={styles.extendInput} min="1" />
            </div>

            <div style={styles.modalActions}>
              <button style={styles.confirmBtn} onClick={handleExtend} disabled={isExtending}>
                {isExtending ? <Icons.Loading /> : (updateAll ? 'Extend All' : 'Extend')}
              </button>
              <button style={styles.cancelBtn} onClick={() => setShowExtendModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Expire Modal */}
      {showExpireModal && selectedStore && (
        <div style={styles.modalOverlay} onClick={() => setShowExpireModal(false)}>
          <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Expire Store</h3>
              <button style={styles.modalClose} onClick={() => setShowExpireModal(false)}>
                <Icons.Close />
              </button>
            </div>
            <div style={styles.modalInfo}>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Store</span>
                <span style={styles.modalInfoValue}>{selectedStore.name}</span>
              </div>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Current</span>
                <span style={styles.modalInfoValue}>{formatDate(selectedStore.expires_at)}</span>
              </div>
            </div>

            <div style={styles.expireOptions}>
              <label style={styles.expireLabel}>Expire this many days ago:</label>
              <div style={styles.expireDaysGrid}>
                <button style={styles.expireOptionBtn} onClick={() => setExpireDays(1)}>1d</button>
                <button style={styles.expireOptionBtn} onClick={() => setExpireDays(3)}>3d</button>
                <button style={styles.expireOptionBtn} onClick={() => setExpireDays(7)}>7d</button>
                <button style={styles.expireOptionBtn} onClick={() => setExpireDays(30)}>30d</button>
              </div>
            </div>

            <div style={styles.extendCustom}>
              <label style={styles.extendCustomLabel}>Custom days ago</label>
              <input type="number" value={expireDays} onChange={(e) => setExpireDays(parseInt(e.target.value) || 0)} style={styles.extendInput} min="1" />
            </div>

            <div style={styles.modalActions}>
              <button style={styles.expireConfirmBtn} onClick={handleExpire} disabled={isExpiring}>
                {isExpiring ? <Icons.Loading /> : 'Expire Store'}
              </button>
              <button style={styles.cancelBtn} onClick={() => setShowExpireModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Change Plan Modal */}
      {showChangePlanModal && selectedStore && (
        <div style={styles.modalOverlay} onClick={() => setShowChangePlanModal(false)}>
          <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>📋 Change Plan</h3>
              <button style={styles.modalClose} onClick={() => setShowChangePlanModal(false)}>
                <Icons.Close />
              </button>
            </div>
            
            <div style={styles.modalInfo}>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Store</span>
                <span style={styles.modalInfoValue}>{selectedStore.name}</span>
              </div>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Current Plan</span>
                <span style={styles.modalInfoValue}>
                  <span style={{...styles.planBadge, 
                    backgroundColor: getPlanColor(selectedStore.plan_type) + '15', 
                    color: getPlanColor(selectedStore.plan_type)
                  }}>
                    {getPlanLabel(selectedStore.plan_type)}
                  </span>
                </span>
              </div>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Expires</span>
                <span style={styles.modalInfoValue}>{formatDate(selectedStore.expires_at)}</span>
              </div>
            </div>

            <div style={styles.planSelectionContainer}>
              <label style={styles.planSelectionLabel}>Select New Plan:</label>
              <div style={styles.planGrid}>
                <button 
                  style={{
                    ...styles.planOptionBtn,
                    ...(selectedPlan === 'trial' ? styles.planOptionSelected : {}),
                    borderColor: selectedPlan === 'trial' ? '#6B7280' : '#e2e8f0',
                    background: selectedPlan === 'trial' ? '#6B728015' : 'transparent',
                  }}
                  onClick={() => setSelectedPlan('trial')}
                >
                  <div style={styles.planOptionName}>Trial</div>
                  <div style={styles.planOptionPrice}>Free</div>
                </button>
                <button 
                  style={{
                    ...styles.planOptionBtn,
                    ...(selectedPlan === 'basic' ? styles.planOptionSelected : {}),
                    borderColor: selectedPlan === 'basic' ? '#8B5CF6' : '#e2e8f0',
                    background: selectedPlan === 'basic' ? '#8B5CF615' : 'transparent',
                  }}
                  onClick={() => setSelectedPlan('basic')}
                >
                  <div style={styles.planOptionName}>Basic</div>
                  <div style={styles.planOptionPrice}>$29/mo</div>
                </button>
                <button 
                  style={{
                    ...styles.planOptionBtn,
                    ...(selectedPlan === 'medium' ? styles.planOptionSelected : {}),
                    borderColor: selectedPlan === 'medium' ? '#F59E0B' : '#e2e8f0',
                    background: selectedPlan === 'medium' ? '#F59E0B15' : 'transparent',
                  }}
                  onClick={() => setSelectedPlan('medium')}
                >
                  <div style={styles.planOptionName}>Medium</div>
                  <div style={styles.planOptionPrice}>$59/mo</div>
                </button>
                <button 
                  style={{
                    ...styles.planOptionBtn,
                    ...(selectedPlan === 'premium' ? styles.planOptionSelected : {}),
                    borderColor: selectedPlan === 'premium' ? '#3B82F6' : '#e2e8f0',
                    background: selectedPlan === 'premium' ? '#3B82F615' : 'transparent',
                  }}
                  onClick={() => setSelectedPlan('premium')}
                >
                  <div style={styles.planOptionName}>Premium</div>
                  <div style={styles.planOptionPrice}>$99/mo</div>
                </button>
              </div>
            </div>

            <div style={styles.modalActions}>
              <button 
                style={styles.changePlanConfirmBtn} 
                onClick={handleChangePlan} 
                disabled={isChangingPlan || selectedPlan === selectedStore?.plan_type}
              >
                {isChangingPlan ? <Icons.Loading /> : 'Change Plan'}
              </button>
              <button 
                style={styles.cancelBtn} 
                onClick={() => {
                  setShowChangePlanModal(false);
                  setSelectedStore(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {showResetPasswordModal && selectedStore && (
        <div style={styles.modalOverlay} onClick={() => setShowResetPasswordModal(false)}>
          <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>🔑 Reset Password</h3>
              <button style={styles.modalClose} onClick={() => {
                setShowResetPasswordModal(false);
                setNewPassword('');
                setResetPasswordError('');
                setResetPasswordSuccess('');
              }}>
                <Icons.Close />
              </button>
            </div>
            
            <div style={styles.modalInfo}>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Store</span>
                <span style={styles.modalInfoValue}>{selectedStore.name}</span>
              </div>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Manager</span>
                <span style={styles.modalInfoValue}>{selectedStore.owner_name}</span>
              </div>
              <div style={styles.modalInfoRow}>
                <span style={styles.modalInfoLabel}>Phone</span>
                <span style={styles.modalInfoValue}>{selectedStore.phone}</span>
              </div>
            </div>

            <div style={styles.passwordInputContainer}>
              <label style={styles.passwordInputLabel}>New Password</label>
              <input
                type="text"
                placeholder="Enter new password (min 6 characters)"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setResetPasswordError('');
                }}
                style={styles.passwordInput}
              />
              {resetPasswordError && (
                <div style={styles.errorText}>{resetPasswordError}</div>
              )}
              {resetPasswordSuccess && (
                <div style={styles.successText}>{resetPasswordSuccess}</div>
              )}
            </div>

            <div style={styles.modalActions}>
              <button 
                style={styles.resetPasswordConfirmBtn} 
                onClick={handleResetPassword} 
                disabled={isResetting || !newPassword}
              >
                {isResetting ? <Icons.Loading /> : 'Reset Password'}
              </button>
              <button 
                style={styles.cancelBtn} 
                onClick={() => {
                  setShowResetPasswordModal(false);
                  setNewPassword('');
                  setResetPasswordError('');
                  setResetPasswordSuccess('');
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================
// STYLES
// ============================================
const styles: Record<string, React.CSSProperties> = {
  container: {
    minHeight: '100vh',
    background: '#f8fafc',
    padding: '12px',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    color: '#0f172a',
  },
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100vh',
  },
  loadingSpinner: {
    width: '40px',
    height: '40px',
    border: '4px solid #e2e8f0',
    borderTop: '4px solid #0f172a',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
  loadingText: {
    marginTop: '16px',
    color: '#64748b',
    fontSize: '14px',
  },
  loginBox: {
    maxWidth: '400px',
    margin: '40px auto',
    background: '#ffffff',
    padding: '32px 24px',
    borderRadius: '16px',
    boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)',
  },
  loginIcon: { fontSize: '48px', textAlign: 'center', marginBottom: '8px' },
  loginTitle: { fontSize: '24px', fontWeight: '700', textAlign: 'center', marginBottom: '4px' },
  loginSub: { fontSize: '14px', textAlign: 'center', color: '#64748b', marginBottom: '32px' },
  inputGroup: { marginBottom: '16px' },
  inputLabel: { display: 'block', fontSize: '13px', fontWeight: '600', color: '#475569', marginBottom: '6px' },
  input: {
    width: '100%',
    padding: '12px 14px',
    background: '#f1f5f9',
    border: '1px solid #e2e8f0',
    borderRadius: '10px',
    color: '#0f172a',
    fontSize: '14px',
    outline: 'none',
  },
  loginBtn: {
    width: '100%',
    padding: '12px',
    background: '#0f172a',
    color: 'white',
    border: 'none',
    borderRadius: '10px',
    fontSize: '15px',
    fontWeight: '700',
    cursor: 'pointer',
    marginTop: '8px',
  },
  error: { color: '#EF4444', fontSize: '13px', marginBottom: '12px', textAlign: 'center' },
  errorBanner: {
    background: '#fef2f2',
    color: '#EF4444',
    padding: '12px 16px',
    borderRadius: '10px',
    marginBottom: '12px',
    border: '1px solid #fecaca',
    fontSize: '14px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '14px 16px',
    background: '#ffffff',
    borderRadius: '12px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
    border: '1px solid #e2e8f0',
    marginBottom: '12px',
  },
  headerLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  headerTitle: { 
    fontSize: '18px', 
    fontWeight: '700',
    margin: 0,
  },
  headerCount: {
    fontSize: '13px',
    color: '#94a3b8',
    background: '#f1f5f9',
    padding: '2px 10px',
    borderRadius: '20px',
    fontWeight: '600',
  },
  logoutBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '8px',
    background: '#fef2f2',
    color: '#EF4444',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    width: '40px',
    height: '40px',
  },
  statsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: '8px',
    marginBottom: '12px',
  },
  statCard: {
    background: '#ffffff',
    padding: '12px 10px',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
    textAlign: 'center',
  },
  statIcon: { 
    color: '#94a3b8', 
    marginBottom: '2px',
    display: 'flex',
    justifyContent: 'center',
  },
  statValue: { 
    fontSize: '20px', 
    fontWeight: '800', 
    color: '#0f172a',
    lineHeight: 1.2,
  },
  statLabel: { 
    fontSize: '10px', 
    color: '#64748b', 
    marginTop: '2px',
    fontWeight: '500',
  },
  searchContainer: {
    marginBottom: '12px',
  },
  searchWrapper: {
    display: 'flex',
    alignItems: 'center',
    background: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '10px',
    padding: '0 12px',
  },
  searchIcon: { color: '#94a3b8', display: 'flex', alignItems: 'center', marginRight: '8px' },
  searchInput: {
    flex: 1,
    padding: '10px 8px',
    border: 'none',
    outline: 'none',
    fontSize: '14px',
    background: 'transparent',
    color: '#0f172a',
    minWidth: '0',
  },
  searchClear: {
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    fontSize: '14px',
    padding: '4px',
  },
  card: {
    background: '#ffffff',
    borderRadius: '12px',
    padding: '12px',
    border: '1px solid #e2e8f0',
    overflow: 'hidden',
  },
  tableWrapper: { 
    overflowX: 'auto',
    margin: '-12px',
    padding: '12px',
  },
  table: { 
    width: '100%', 
    borderCollapse: 'collapse', 
    fontSize: '13px',
    minWidth: '650px',
  },
  th: {
    textAlign: 'left',
    padding: '8px 10px',
    color: '#94a3b8',
    fontWeight: '600',
    fontSize: '11px',
    borderBottom: '2px solid #f1f5f9',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
  },
  td: { 
    padding: '10px 10px', 
    borderBottom: '1px solid #f1f5f9', 
    fontSize: '13px',
    verticalAlign: 'middle',
  },
  storeInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  storeName: { 
    fontWeight: '600',
    fontSize: '14px',
  },
  storeCode: {
    fontFamily: 'monospace',
    fontSize: '11px',
    color: '#94a3b8',
  },
  primaryBadge: {
    fontSize: '12px',
  },
  planBadge: { 
    display: 'inline-block', 
    padding: '2px 8px', 
    borderRadius: '20px', 
    fontSize: '11px', 
    fontWeight: '600',
    whiteSpace: 'nowrap',
  },
  statusBadge: { 
    display: 'inline-block', 
    padding: '2px 8px', 
    borderRadius: '20px', 
    fontSize: '11px', 
    fontWeight: '600',
    whiteSpace: 'nowrap',
  },
  date: { color: '#64748b', fontSize: '12px' },
  expiredDate: { color: '#EF4444', fontWeight: '600', fontSize: '12px' },
  expiredRow: { background: '#fef2f2' },
  soonRow: { background: '#fffbeb' },
  empty: { textAlign: 'center', color: '#94a3b8', padding: '30px 10px' },
  actionButtons: {
    display: 'flex',
    gap: '6px',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  extendBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 10px',
    background: '#ecfdf5',
    color: '#10B981',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '600',
    width: '32px',
    height: '32px',
  },
  planBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 10px',
    background: '#e0f2fe',
    color: '#0284c7',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '600',
    width: '32px',
    height: '32px',
  },
  expireBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 10px',
    background: '#fef2f2',
    color: '#EF4444',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '600',
    width: '32px',
    height: '32px',
  },
  resetPasswordBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 10px',
    background: '#fef3c7',
    color: '#D97706',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '600',
    width: '32px',
    height: '32px',
  },
  pagination: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '12px',
    paddingTop: '12px',
    marginTop: '4px',
    borderTop: '1px solid #f1f5f9',
  },
  pageBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 12px',
    background: '#f1f5f9',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '500',
    color: '#0f172a',
    minWidth: '36px',
    height: '36px',
  },
  pageInfo: { 
    fontSize: '13px', 
    color: '#64748b',
    fontWeight: '500',
  },
  skeleton: {
    background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)',
    backgroundSize: '200% 100%',
    animation: 'skeleton-loading 1.5s infinite',
    borderRadius: '4px',
    height: '14px',
  },
  skeletonCell: { padding: '10px 10px' },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(0,0,0,0.5)',
    backdropFilter: 'blur(4px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '16px',
  },
  modal: {
    background: '#ffffff',
    borderRadius: '16px',
    padding: '20px',
    maxWidth: '400px',
    width: '100%',
    boxShadow: '0 20px 60px rgba(0,0,0,0.15)',
    maxHeight: '90vh',
    overflowY: 'auto',
  },
  modalHeader: { 
    display: 'flex', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    marginBottom: '14px' 
  },
  modalTitle: { fontSize: '18px', fontWeight: '700', margin: 0 },
  modalClose: { 
    background: 'none', 
    border: 'none', 
    color: '#94a3b8', 
    cursor: 'pointer', 
    padding: '4px',
    display: 'flex',
  },
  modalInfo: { 
    background: '#f8fafc', 
    padding: '12px', 
    borderRadius: '10px', 
    marginBottom: '14px' 
  },
  modalInfoRow: { 
    display: 'flex', 
    justifyContent: 'space-between', 
    padding: '3px 0',
    gap: '12px',
  },
  modalInfoLabel: { 
    color: '#94a3b8', 
    fontSize: '13px',
    flexShrink: 0,
  },
  modalInfoValue: { 
    fontWeight: '600', 
    fontSize: '13px',
    textAlign: 'right',
    wordBreak: 'break-word',
  },
  updateAllContainer: {
    marginBottom: '14px',
    padding: '10px',
    background: '#ecfdf5',
    borderRadius: '10px',
    border: '1px solid #d1fae5',
  },
  updateAllLabel: { 
    display: 'flex', 
    alignItems: 'center', 
    gap: '8px', 
    fontSize: '14px', 
    fontWeight: '600', 
    cursor: 'pointer' 
  },
  updateAllCheckbox: { 
    width: '18px', 
    height: '18px', 
    accentColor: '#10B981', 
    cursor: 'pointer' 
  },
  extendOptions: { 
    display: 'grid', 
    gridTemplateColumns: 'repeat(4, 1fr)', 
    gap: '6px', 
    marginBottom: '12px' 
  },
  extendOptionBtn: {
    padding: '8px',
    background: '#f1f5f9',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    color: '#475569',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '500',
    textAlign: 'center',
  },
  expireOptions: {
    marginBottom: '14px',
  },
  expireLabel: {
    display: 'block',
    fontSize: '13px',
    fontWeight: '600',
    color: '#475569',
    marginBottom: '8px',
  },
  expireDaysGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: '6px',
  },
  expireOptionBtn: {
    padding: '8px',
    background: '#fef2f2',
    border: '1px solid #fecaca',
    borderRadius: '8px',
    color: '#EF4444',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: '500',
    textAlign: 'center',
  },
  planSelectionContainer: {
    marginBottom: '16px',
  },
  planSelectionLabel: {
    display: 'block',
    fontSize: '13px',
    fontWeight: '600',
    color: '#475569',
    marginBottom: '8px',
  },
  planGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, 1fr)',
    gap: '8px',
  },
  planOptionBtn: {
    padding: '12px',
    border: '2px solid #e2e8f0',
    borderRadius: '10px',
    cursor: 'pointer',
    textAlign: 'center',
    transition: 'all 0.2s',
    background: 'transparent',
  },
  planOptionSelected: {
    borderColor: '#0f172a',
    boxShadow: '0 0 0 3px rgba(15, 23, 42, 0.1)',
  },
  planOptionName: {
    fontSize: '14px',
    fontWeight: '600',
    color: '#0f172a',
  },
  planOptionPrice: {
    fontSize: '12px',
    color: '#64748b',
    marginTop: '4px',
  },
  extendCustom: { 
    display: 'flex', 
    alignItems: 'center', 
    gap: '10px', 
    marginBottom: '16px' 
  },
  extendCustomLabel: { 
    fontSize: '13px', 
    fontWeight: '600', 
    color: '#475569',
    flexShrink: 0,
  },
  extendInput: {
    width: '70px',
    padding: '8px 10px',
    background: '#f1f5f9',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    fontSize: '14px',
    textAlign: 'center',
  },
  passwordInputContainer: {
    marginBottom: '16px',
  },
  passwordInputLabel: {
    display: 'block',
    fontSize: '13px',
    fontWeight: '600',
    color: '#475569',
    marginBottom: '6px',
  },
  passwordInput: {
    width: '100%',
    padding: '10px 12px',
    background: '#f1f5f9',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    fontSize: '14px',
    color: '#0f172a',
    outline: 'none',
  },
  errorText: {
    color: '#EF4444',
    fontSize: '13px',
    marginTop: '4px',
  },
  successText: {
    color: '#10B981',
    fontSize: '13px',
    marginTop: '4px',
  },
  modalActions: { 
    display: 'grid', 
    gridTemplateColumns: '2fr 1fr', 
    gap: '8px' 
  },
  confirmBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '10px',
    background: '#0f172a',
    color: 'white',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    fontWeight: '600',
    fontSize: '14px',
  },
  expireConfirmBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '10px',
    background: '#EF4444',
    color: 'white',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    fontWeight: '600',
    fontSize: '14px',
  },
  changePlanConfirmBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '10px',
    background: '#0284c7',
    color: 'white',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    fontWeight: '600',
    fontSize: '14px',
  },
  resetPasswordConfirmBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: '10px',
    background: '#D97706',
    color: 'white',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    fontWeight: '600',
    fontSize: '14px',
  },
  cancelBtn: {
    padding: '10px',
    background: '#f1f5f9',
    color: '#475569',
    border: 'none',
    borderRadius: '10px',
    cursor: 'pointer',
    fontWeight: '600',
    fontSize: '14px',
  },
};

// ============================================
// ADD GLOBAL KEYFRAME ANIMATION
// ============================================
if (typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = `
    @keyframes skeleton-loading {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    @keyframes spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    input:focus { border-color: #0f172a !important; box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.1) !important; }
    button:hover { opacity: 0.85; }
    @media (max-width: 768px) {
      .actionButtons { flex-wrap: wrap; }
    }
  `;
  document.head.appendChild(style);
}