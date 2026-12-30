/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import { MsalProvider, useMsal } from "@azure/msal-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const appScopes = ["api://87aa3687-66a4-4fab-bf59-70de6bf768fa/access_as_user"];

type AuthContextValue = {
  account: AccountInfo | null;
  isAuthenticated: boolean;
  isAuthReady: boolean;
  login: (selectAccount?: boolean) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function AuthProviderInner({ children }: { children: ReactNode }) {
  const { instance, accounts, inProgress } = useMsal();
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);

  useEffect(() => {
    if (inProgress !== "none") return;

    let cancelled = false;
    const initialize = async () => {
      const activeAccount = instance.getActiveAccount() ?? accounts[0] ?? null;

      if (activeAccount) {
        instance.setActiveAccount(activeAccount);
        localStorage.setItem("profileId", String(activeAccount.idTokenClaims?.oid ?? ""));
        localStorage.setItem("preferred_username", String(activeAccount.idTokenClaims?.preferred_username ?? ""));
        localStorage.setItem("account_id", activeAccount.homeAccountId);

        try {
          const token = await instance.acquireTokenSilent({ account: activeAccount, scopes: appScopes });
          localStorage.setItem("appToken", token.accessToken);
        } catch {
          localStorage.removeItem("appToken");
        }
      }

      if (!cancelled) {
        setAccount(activeAccount);
        setIsAuthReady(true);
      }
    };

    initialize();
    return () => {
      cancelled = true;
    };
  }, [accounts, inProgress, instance]);

  const login = async (selectAccount = false) => {
    await instance.loginRedirect({ scopes: appScopes, prompt: selectAccount ? "select_account" : undefined });
  };

  const logout = async () => {
    localStorage.removeItem("appToken");
    localStorage.removeItem("profileId");
    localStorage.removeItem("preferred_username");
    localStorage.removeItem("account_id");
    await instance.logoutRedirect({ account, postLogoutRedirectUri: `${window.location.origin}/login` });
  };

  return (
    <AuthContext.Provider value={{ account, isAuthenticated: Boolean(account), isAuthReady, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function AuthProvider({ children, msalInstance }: { children: ReactNode; msalInstance: IPublicClientApplication }) {
  return (
    <MsalProvider instance={msalInstance}>
      <AuthProviderInner>{children}</AuthProviderInner>
    </MsalProvider>
  );
}

export function useAuthState() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuthState must be used within AuthProvider");
  return context;
}
