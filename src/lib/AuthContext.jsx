import React, { createContext, useState, useContext, useCallback } from 'react';

const AuthContext = createContext(null);

// Groups Vote uses its own participant/admin sessions, not Base44 app auth.
export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const checkAppState = useCallback(async () => {}, []);
  const checkUserAuth = useCallback(async () => {}, []);
  const logout = useCallback(() => setUser(null), []);
  const navigateToLogin = useCallback(() => {}, []);

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: false,
      isLoadingAuth: false,
      isLoadingPublicSettings: false,
      authError: null,
      appPublicSettings: null,
      authChecked: true,
      logout,
      navigateToLogin,
      checkUserAuth,
      checkAppState,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
