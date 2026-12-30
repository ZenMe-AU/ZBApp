/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import AppRoutes from "./AppRoutes";
import { useAuthState } from "./auth/AuthProvider";
import Login from "./routes/Login";

function ProtectedQuest3Tier() {
  const { isAuthenticated, isAuthReady } = useAuthState();
  const location = useLocation();

  if (!isAuthReady) return <p>Loading...</p>;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <AppRoutes />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/quest3Tier/*" element={<ProtectedQuest3Tier />} />
      <Route path="*" element={<Navigate to="/quest3Tier" replace />} />
    </Routes>
  );
}
