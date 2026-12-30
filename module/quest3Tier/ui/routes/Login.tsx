/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { Box, Button, Card, CardContent, CircularProgress, Stack, Typography } from "@mui/material";
import { Navigate } from "react-router-dom";
import { useAuthState } from "../auth/AuthProvider";

export default function Login() {
  const { isAuthenticated, isAuthReady, login } = useAuthState();

  if (!isAuthReady) return <CircularProgress />;
  if (isAuthenticated) return <Navigate to="/quest3Tier" replace />;

  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", bgcolor: "#f5f5f5", p: 2 }}>
      <Card sx={{ width: "100%", maxWidth: 420 }}>
        <CardContent>
          <Stack spacing={2}>
            <Typography variant="h4">Quest 3 Tier</Typography>
            <Typography color="text.secondary">Sign in to continue.</Typography>
            <Button variant="contained" onClick={() => login(false)}>Sign in</Button>
            <Button variant="outlined" onClick={() => login(true)}>Use another account</Button>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
