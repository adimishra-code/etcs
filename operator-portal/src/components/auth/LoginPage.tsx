import React, { useState, FormEvent } from 'react';
import { motion } from 'framer-motion';
import { Shield, Mail, Lock, AlertTriangle, Loader } from 'lucide-react';
import { authApi } from '../../services/api';
import { usePortalStore } from '../../store';
import { AuthUser, UserRole } from '../../types';

export const LoginPage: React.FC = () => {
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [error,    setError]    = useState('');
  const [loading,  setLoading]  = useState(false);
  const login = usePortalStore((s) => s.login);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError('Email and password are required');
      return;
    }
    setError('');
    setLoading(true);

    try {
      const res = await authApi.login(email.trim().toLowerCase(), password) as {
        data: {
          user: { id: string; name: string; email: string; role: string };
          accessToken: string;
          refreshToken: string;
        };
      };

      const { user: u, accessToken, refreshToken } = res.data;

      // Role check — only admin and operator can access operator portal
      if (!['admin', 'operator'].includes(u.role)) {
        setError('Access denied. Operator or Admin role required.');
        setLoading(false);
        return;
      }

      const authUser: AuthUser = {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role as UserRole,
      };

      login(authUser, accessToken, refreshToken);
    } catch (err: unknown) {
      const e = err as { message?: string };
      if (e.message?.includes('Invalid credentials') || e.message?.includes('401')) {
        setError('Invalid email or password');
      } else {
        setError(e.message ?? 'Login failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4"
      style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(0,229,255,0.06) 0%, #0A0E1A 60%)' }}>

      {/* Background grid */}
      <div className="fixed inset-0 opacity-[0.025] pointer-events-none"
        style={{ backgroundImage: 'linear-gradient(rgba(0,229,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(0,229,255,1) 1px, transparent 1px)', backgroundSize: '48px 48px' }} />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-md relative z-10"
      >
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-card border border-white/[0.06] mb-4 relative">
            <Shield size={28} style={{ color: '#00E5FF', filter: 'drop-shadow(0 0 12px rgba(0,229,255,0.5))' }} />
          </div>
          <h1 className="text-2xl font-bold text-txt-primary tracking-tight">Operator Portal</h1>
          <p className="text-txt-muted text-sm mt-1">Emergency Traffic Control System</p>
        </div>

        {/* Card */}
        <div className="card p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Email */}
            <div>
              <label className="label block mb-2">Email</label>
              <div className="relative">
                <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
                <input
                  type="email"
                  className="input pl-9"
                  placeholder="operator@emergency.gov"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  autoComplete="email"
                  autoFocus
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="label block mb-2">Password</label>
              <div className="relative">
                <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
                <input
                  type="password"
                  className="input pl-9"
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
            </div>

            {/* Error */}
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-red-muted border border-red/[0.25] text-red text-sm"
                style={{ background: 'rgba(255,23,68,0.1)', borderColor: 'rgba(255,23,68,0.3)', color: '#FF1744' }}
              >
                <AlertTriangle size={14} className="shrink-0" />
                {error}
              </motion.div>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary w-full mt-2"
              style={{ padding: '12px 20px', fontSize: '15px' }}
            >
              {loading ? (
                <><Loader size={16} className="animate-spin" />Signing in...</>
              ) : (
                <><Shield size={16} />Sign In</>
              )}
            </button>
          </form>

          {/* Role notice */}
          <p className="text-center text-xs text-txt-muted mt-6">
            Access restricted to <span style={{ color: '#00E5FF' }}>Operator</span> and <span style={{ color: '#00E5FF' }}>Admin</span> roles
          </p>
        </div>

        <p className="text-center text-xs text-txt-muted mt-4">
          ETCS v1.0 — Secure Channel
        </p>
      </motion.div>
    </div>
  );
};
