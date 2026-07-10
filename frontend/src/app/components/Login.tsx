import { useState } from "react";
import { useNavigate } from "react-router";
import { Lock, Mail } from "lucide-react";
import { TunisieTelecomLogo } from "./TunisieTelecomLogo";
import api from "../lib/api";

export function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  setLoginError(null);

  // Normalize email only; passwords must be checked exactly as typed.
  const trimmedEmail = email.trim().toLowerCase();
  const submittedPassword = password;

  if (!trimmedEmail || !submittedPassword) {
    setLoginError("Email and password are required");
    return;
  }

  try {
    const response = await api.post("login/", {
      email: trimmedEmail,
      password: submittedPassword,
    });

    const token = response.data.access;
    const user = response.data.user;

    // Save token in local storage
    localStorage.setItem("token", token);
    // Save user data in local storage
    localStorage.setItem("user", JSON.stringify(user));

    // Redirect to dashboard
    navigate('/app');

  } catch (error) {
    console.error(error);
    setLoginError("Invalid email or password. Please try again.");
  }
};

  return (
    <div className="min-h-screen bg-gradient-to-br from-red-50 via-yellow-50 to-blue-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-2xl p-8">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-24 h-24 mb-4">
              <TunisieTelecomLogo />
            </div>
            <h1 className="mb-2">KPI Analytics Platform</h1>
            <p className="text-muted-foreground">Tunisie Telecom Dashboard</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label htmlFor="email" className="block mb-2">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setLoginError(null);
                  }}
                  placeholder="your.email@tunisietelecom.tn"
                  className="w-full pl-11 pr-4 py-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block mb-2">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLoginError(null);
                  }}
                  placeholder="Enter your password"
                  className="w-full pl-11 pr-4 py-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
            </div>

            {loginError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {loginError}
              </div>
            )}

            <div className="text-right">
              <button
                type="button"
                onClick={() => navigate("/forgot-password")}
                className="text-sm text-blue-600 hover:text-blue-700 bg-none border-none cursor-pointer"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-gradient-to-r from-red-500 via-yellow-500 to-blue-500 text-white rounded-lg hover:shadow-lg transition-all duration-200"
            >
              Sign In
            </button>
          </form>

          <div className="mt-6 text-center text-sm text-muted-foreground">
            <p>Need help? Contact IT Support</p>
          </div>
        </div>
      </div>
    </div>
  );
}
