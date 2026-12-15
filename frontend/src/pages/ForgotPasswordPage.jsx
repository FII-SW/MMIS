import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import API from "../api";
import { apiErrorMessage } from "../utils/apiError";

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const res = await API.post("/auth/forgot-password", {
        username: username.trim(),
        email: email.trim(),
      });
      setResult(res.data || {});
    } catch (err) {
      setError(apiErrorMessage(err, "Could not start the password reset. Try again."));
    } finally {
      setLoading(false);
    }
  };

  const onScreen = result?.delivery === "onscreen" && result?.reset_path;
  const emailed = result?.delivery === "email";
  const failed = result && result.matched === false;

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
            <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-200">Forgot password</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Enter your MMIS username and the email on your account. Works even when email sending is not set up.
            </p>
          </div>

          {result ? (
            <div className="space-y-4">
              <div
                className={`rounded-lg border px-3 py-3 text-sm ${
                  failed
                    ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100"
                    : emailed
                      ? "border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-200"
                      : "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100"
                }`}
              >
                {result.message}
              </div>

              {onScreen && (
                <button
                  type="button"
                  onClick={() => navigate(result.reset_path)}
                  className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Continue — choose a new password
                </button>
              )}

              {failed && (
                <p className="text-center text-[11px] text-gray-500 dark:text-gray-400">
                  Tip: a Super Admin can set your email under Users, or reset your password for you.
                </p>
              )}

              <div className="flex flex-col gap-2">
                {!failed && !onScreen && (
                  <Link
                    to="/"
                    className="block w-full rounded-lg bg-blue-600 py-2.5 text-center text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Back to sign in
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setError("");
                  }}
                  className="w-full rounded-lg border border-gray-300 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Try again
                </button>
                {(failed || onScreen) && (
                  <Link
                    to="/"
                    className="block text-center text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Back to sign in
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="mb-3">
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Username</label>
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Your MMIS username"
                  className="w-full rounded-lg border-2 border-gray-300 py-2 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setError("");
                  }}
                  required
                  disabled={loading}
                />
              </div>

              <div className="mb-4">
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Email address</label>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="name@fii-usa.com"
                  className="w-full rounded-lg border-2 border-gray-300 py-2 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError("");
                  }}
                  required
                  disabled={loading}
                />
                <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                  Must match the email saved on your MMIS user profile.
                </p>
              </div>

              {error && (
                <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 dark:border-red-800 dark:bg-red-900/20">
                  <p className="text-center text-xs text-red-600 dark:text-red-400">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !username.trim() || !email.trim()}
                className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white shadow-md transition-all hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-400 dark:bg-blue-700 dark:disabled:bg-gray-600"
              >
                {loading ? "Checking…" : "Continue"}
              </button>

              <p className="mt-4 text-center text-xs text-gray-500 dark:text-gray-400">
                Remembered it?{" "}
                <Link to="/" className="font-semibold text-blue-600 hover:underline dark:text-blue-400">
                  Back to sign in
                </Link>
              </p>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
