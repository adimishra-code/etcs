import React, { FormEvent, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Loader2, Lock, Mail, Shield, LogIn, Sparkles, Radar, Brain } from 'lucide-react';
import { authApi, tokenStorage } from '../../services/api';

type LoginPageProps = {
  onLoginSuccess: () => void;
};

const ALLOWED_ROLES = new Set(['admin', 'operator', 'analytics']);

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const hint = useMemo(
    () => 'Use an operator, admin, or analytics account to unlock the live control dashboard.',
    []
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError('Email and password are required.');
      return;
    }

    setError('');
    setLoading(true);

    try {
      const res = await authApi.login(email.trim().toLowerCase(), password) as {
        success: boolean;
        data: {
          user: { id: string; name: string; email: string; role: string };
          accessToken: string;
          refreshToken: string;
        };
      };

      const { user, accessToken, refreshToken } = res.data;

      if (!ALLOWED_ROLES.has(user.role)) {
        tokenStorage.clear();
        setError('This account cannot access the dashboard.');
        return;
      }

      tokenStorage.set(accessToken);
      tokenStorage.setRefresh(refreshToken);
      onLoginSuccess();
    } catch (err: unknown) {
      const e = err as { message?: string; status?: number };
      if (e.status === 401) {
        setError('Invalid email or password.');
      } else {
        setError(e.message ?? 'Login failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen relative overflow-hidden flex items-center justify-center px-4"
      style={{
        background:
          'radial-gradient(circle at top, rgba(0,229,255,0.09) 0%, rgba(10,14,26,1) 52%, rgba(6,8,15,1) 100%)',
      }}
    >
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.035]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(0,229,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(0,229,255,1) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-1/4 top-16 h-80 w-80 rounded-full bg-cyan-DEFAULT/10 blur-3xl" />
        <div className="absolute right-1/4 bottom-16 h-96 w-96 rounded-full bg-blue-DEFAULT/10 blur-3xl" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45 }}
        className="relative z-10 w-full max-w-6xl"
      >
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-6 items-stretch">
          <div className="card relative p-8 lg:p-10 overflow-hidden backdrop-blur-2xl">
            <div className="absolute inset-0 pointer-events-none opacity-60"
              style={{ background: 'radial-gradient(circle at top left, rgba(0,229,255,0.12), transparent 40%)' }} />
            <div className="relative z-10 h-full flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-cyan-DEFAULT/20 bg-cyan-DEFAULT/10 px-3 py-1 text-[10px] font-semibold tracking-[0.28em] uppercase text-cyan-DEFAULT mb-6">
                  <Sparkles size={11} />
                  Secure City Operations
                </div>

                <div className="max-w-xl">
                  <h1 className="text-[40px] lg:text-[52px] leading-[0.95] font-black tracking-tight text-text-primary">
                    ETCS
                    <span className="block text-cyan-DEFAULT text-neon-cyan">Command Center</span>
                  </h1>
                  <p className="mt-5 text-sm lg:text-[15px] text-text-muted max-w-lg">
                    Authenticate to unlock the live smart-city dashboard, corridor control, emergency tracking,
                    and realtime signal operations.
                  </p>
                </div>

                <div className="mt-8 grid sm:grid-cols-3 gap-3">
                  {[
                    ['Live Map', 'Google Maps routing'],
                    ['Signal Ops', 'Corridor control'],
                    ['AI Ready', 'YOLO + fallback'],
                  ].map(([title, desc]) => (
                    <div key={title} className="rounded-2xl border border-white/[0.06] bg-white/[0.03] px-4 py-4">
                      <div className="flex items-center gap-2 text-cyan-DEFAULT text-sm font-semibold">
                        {title === 'Live Map' ? <Radar size={15} /> : title === 'Signal Ops' ? <Shield size={15} /> : <Brain size={15} />}
                        {title}
                      </div>
                      <div className="mt-1 text-[11px] text-text-muted">{desc}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-10 grid sm:grid-cols-2 gap-3 text-xs text-text-muted">
                <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3">
                  <div className="font-semibold text-text-primary mb-1">Protected Access</div>
                  Login is required before the dashboard loads live data.
                </div>
                <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3">
                  <div className="font-semibold text-text-primary mb-1">Realtime Ready</div>
                  Socket updates begin only after a valid session is established.
                </div>
              </div>
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08, duration: 0.45 }}
            className="card p-8 lg:p-10 shadow-panel-lg backdrop-blur-2xl"
          >
            <div className="text-center mb-8">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-white/[0.04] border border-white/[0.08] shadow-panel-lg mb-4">
                <Shield size={30} className="text-cyan-DEFAULT" style={{ filter: 'drop-shadow(0 0 12px rgba(0,229,255,0.55))' }} />
              </div>
              <p className="text-[10px] uppercase tracking-[0.35em] text-cyan-DEFAULT font-bold">City Operations Dashboard</p>
              <h2 className="mt-2 text-3xl font-bold text-text-primary tracking-tight">Secure Access</h2>
              <p className="mt-2 text-sm text-text-muted">Sign in to open the full smart-city control dashboard.</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="label block mb-2">Email</label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                  <input
                    type="email"
                    className="input pl-10"
                    placeholder="operator@etcs.local"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label className="label block mb-2">Password</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                  <input
                    type="password"
                    className="input pl-10"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                </div>
              </div>

              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-start gap-2 rounded-2xl border border-red-DEFAULT/30 bg-red-DEFAULT/10 px-3 py-2.5 text-sm text-red-DEFAULT"
                >
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </motion.div>
              )}

              <button type="submit" disabled={loading} className="btn btn-primary w-full py-3 text-[15px]">
                {loading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Signing in…
                  </>
                ) : (
                  <>
                    <LogIn size={16} />
                    Enter Dashboard
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-4 py-3 text-xs text-text-muted">
              {hint}
            </div>
          </motion.div>
        </div>

        <p className="mt-5 text-center text-[11px] tracking-[0.2em] uppercase text-text-dim">
          ETCS · Live Monitoring · Encrypted Session
        </p>
      </motion.div>
    </div>
  );
};

export default LoginPage;
