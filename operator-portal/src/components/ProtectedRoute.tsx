import React, { useEffect } from 'react';
import { usePortalStore } from '../store';
import { LoginPage } from './auth/LoginPage';

interface Props { children: React.ReactNode; }

export const ProtectedRoute: React.FC<Props> = ({ children }) => {
  const isAuthenticated = usePortalStore(s => s.isAuthenticated);
  const user = usePortalStore(s => s.user);
  const logout = usePortalStore(s => s.logout);

  const allowedRole = user ? ['operator', 'admin'].includes(user.role) : false;

  useEffect(() => {
    if (isAuthenticated && user && !allowedRole) {
      logout();
    }
  }, [isAuthenticated, user, allowedRole, logout]);

  if (!isAuthenticated || !allowedRole) return <LoginPage />;
  return <>{children}</>;
};
