// src/components/ProtectedLayout.jsx — Auth gate + persistent TopNav wrapper for protected routes
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import TopNav from "./TopNav";

export default function ProtectedLayout() {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-950">
        <div className="animate-spin h-10 w-10 rounded-full border-2 border-violet-500 border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) return <Navigate to="/login" replace />;

  return (
    <div className="min-h-screen bg-gray-950">
      <TopNav />
      <main>
        <Outlet />
      </main>
    </div>
  );
}