/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth/AuthProvider";
import { msalInstance } from "./auth/msalInstance";

await msalInstance.initialize();
const redirectResult = await msalInstance.handleRedirectPromise();
if (redirectResult?.account) msalInstance.setActiveAccount(redirectResult.account);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider msalInstance={msalInstance}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>
);
