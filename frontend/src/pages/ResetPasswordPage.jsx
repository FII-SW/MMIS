import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import API from "../api";
import PasswordVisibilityButton from "../components/PasswordVisibilityButton";
import { apiErrorMessage } from "../utils/apiError";

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = useMemo(() => (params.get("token") || "").trim(), [params]);
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!token) {
      setError("This reset link is missing or incomplete. Request a new one from the sign-in page.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      await API.post("/auth/reset-password", { token, new_password: password });
      setDone(true);
      setTimeout(() => navigate("/"), 2500);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not reset the password. Request a new link and try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-start justify-center overflow-y-auto bg-gradient-to-br from-blue-100 via-blue-50 to-indigo-100 py-4 transition-colors sm:items-center dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 h-80 w-80 rounded-full bg-blue-200 opacity-20 blur-3xl dark:bg-blue-900" />
        <div className="absolute -bottom-40 -left-40 h-96 w-96 rounded-full bg-indigo-200 opacity-20 blur-3xl dark:bg-indigo-900" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px] dark:bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)]" />
      </div>

      <div className="relative z-10 w-full max-w-md px-4 py-4 sm:px-6">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-gray-100 bg-white p-5 shadow-2xl transition-colors sm:p-6 dark:border-gray-700 dark:bg-gray-800"
        >
          <div className="mb-4 text-center">
            <h1 className="mb-1 text-3xl font-bold text-blue-600 dark:text-blue-400">MMIS</h1>
            <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-200">Choose a new password</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">Use at least 6 characters.</p>
          </div>

          {!token && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
              This page needs a valid link from your email.{" "}
              <Link to="/forgot-password" className="font-semibold underline">
                Request a new reset link
              </Link>
              .
            </div>
          )}

          {done ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-200">
                Password updated. Taking you to sign in…
              </div>
              <Link to="/" className="block text-center text-sm font-semibold text-blue-600 hover:underline dark:text-blue-400">
                Sign in now
              </Link>
            </div>
          ) : (
            <>
              <div className="mb-3">
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">New password</label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    className="w-full rounded-lg border-2 border-gray-300 py-2 pl-3 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError("");
                    }}
                    required
                    disabled={loading || !token}
                    minLength={6}
                  />
                  <PasswordVisibilityButton
                    visible={showPassword}
                    onToggle={() => setShowPassword((v) => !v)}
                    disabled={loading}
                  />
                </div>
              </div>

              <div className="mb-4">
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Confirm password</label>
                <div className="relative">
                  <input
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    className="w-full rounded-lg border-2 border-gray-300 py-2 pl-3 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                    value={confirm}
                    onChange={(e) => {
                      setConfirm(e.target.value);
                      setError("");
                    }}
                    required
                    disabled={loading || !token}
                    minLength={6}
                  />
                  <PasswordVisibilityButton
                    visible={showConfirm}
                    onToggle={() => setShowConfirm((v) => !v)}
                    disabled={loading}
                  />
                </div>
              </div>

              {error && (
                <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 dark:border-red-800 dark:bg-red-900/20">
                  <p className="text-center text-xs text-red-600 dark:text-red-400">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !token || !password || !confirm}
                className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-400 dark:bg-blue-700 dark:disabled:bg-gray-600"
              >
                {loading ? "Saving…" : "Update password"}
              </button>

              <p className="mt-4 text-center text-xs text-gray-500 dark:text-gray-400">
                <Link to="/forgot-password" className="font-semibold text-blue-600 hover:underline dark:text-blue-400">
                  Request a new link
                </Link>
                {" · "}
                <Link to="/" className="font-semibold text-blue-600 hover:underline dark:text-blue-400">
                  Sign in
                </Link>
              </p>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
