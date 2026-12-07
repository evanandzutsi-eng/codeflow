// src/components/TopNav.jsx — Slim top bar for authenticated pages.
// Primary navigation lives in AppSidebar; this bar handles the mobile drawer
// toggle, credits, and account actions.
import { useState, useRef, useEffect } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { Menu } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useBilling } from "../context/BillingContext";

const PAGE_TITLES = [
  { prefix: "/chat", label: "Chat" },
  { prefix: "/image", label: "Images" },
  { prefix: "/dashboard", label: "Dashboard" },
  { prefix: "/billing", label: "Billing" },
];

export default function TopNav({ onMenuClick = () => {}, menuOpen = false }) {
  const { user, logout } = useAuth();
  const { credits } = useBilling();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpenState, setMenuOpenState] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef(null);

  // Close the account dropdown when clicking outside it
  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpenState(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
      setMenuOpenState(false);
      navigate("/login", { replace: true });
    }
  }

  const initials = (user?.name || user?.email || "?")
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const sectionLabel =
    PAGE_TITLES.find((item) => location.pathname.startsWith(item.prefix))?.label || "CodeFlow";

  return (
    <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-gray-800 bg-gray-950/90 px-4 sm:px-6">
      {/* Mobile drawer toggle + section title */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-white lg:hidden"
          aria-label="Open navigation menu"
          aria-controls="app-sidebar"
          aria-expanded={menuOpen}
        >
          <Menu className="h-5 w-5" />
        </button>
        <Link to="/dashboard" className="flex items-center gap-2 lg:hidden">
          <span className="text-xl">⚡</span>
          <span className="font-semibold tracking-tight text-white">CodeFlow</span>
        </Link>
        <span className="hidden text-sm font-medium text-gray-300 lg:block">{sectionLabel}</span>
      </div>

      {/* Credits + user menu */}
      <div className="flex items-center gap-3">
        <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-gray-800 bg-gray-900 px-3 py-1.5 text-xs text-gray-300">
          <span className="text-violet-400">●</span>
          {user?.credits ?? credits ?? 0} credits
        </span>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpenState((o) => !o)}
            className="flex items-center gap-2 rounded-full border border-gray-800 bg-gray-900 py-1 pl-1 pr-2 transition-colors hover:border-gray-700"
            aria-haspopup="true"
            aria-expanded={menuOpenState}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-violet-600 text-xs font-semibold text-white">
              {initials}
            </span>
            <span className="hidden max-w-[120px] truncate text-sm text-gray-200 sm:inline">
              {user?.name || user?.email}
            </span>
            <svg className={`h-4 w-4 text-gray-500 transition-transform ${menuOpenState ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {menuOpenState && (
            <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border border-gray-800 bg-gray-900 shadow-2xl">
              <div className="border-b border-gray-800 px-4 py-3">
                <p className="truncate text-sm font-medium text-white">{user?.name}</p>
                <p className="truncate text-xs text-gray-500">{user?.email}</p>
              </div>
              <Link
                to="/billing"
                onClick={() => setMenuOpenState(false)}
                className="block px-4 py-2.5 text-sm text-gray-300 transition-colors hover:bg-gray-800"
              >
                Manage billing
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full px-4 py-2.5 text-left text-sm text-red-400 transition-colors hover:bg-red-500/10 disabled:opacity-50"
              >
                {signingOut ? "Signing out..." : "Log out"}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
