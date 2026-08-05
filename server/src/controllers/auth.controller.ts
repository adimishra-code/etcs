import { Request, Response } from 'express';
import { User } from '../models/User';
import { issueTokenPair, verifyRefreshToken } from '../services/tokenService';
import { auditService } from '../services/auditService';
import { AppError, sendSuccess, asyncHandler } from '../middleware/errorHandler';
import { UserRole } from '../types/enums';

export const login = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { email, password } = req.body as { email: string; password: string };

    const user = await User.findOne({ email: email.toLowerCase(), isActive: true })
      .select('+passwordHash');

    if (!user || !(await user.comparePassword(password))) {
      await auditService.logAuthEvent(
        'unknown',
        'failed_login',
        req.ip,
        false,
        `Failed login attempt for ${email}`
      );
      throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    const tokens = issueTokenPair({ sub: user._id.toString(), email: user.email, role: user.role });

    await User.findByIdAndUpdate(user._id, { lastLoginAt: new Date() });
    await auditService.logAuthEvent(user._id.toString(), 'login', req.ip);

    sendSuccess(res, {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      ...tokens,
    });
  }
);

export const refresh = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { refreshToken } = req.body as { refreshToken: string };
    if (!refreshToken) throw new AppError('Refresh token required', 400);

    let payload: { sub: string };
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw new AppError('Invalid or expired refresh token', 401);
    }

    const user = await User.findById(payload.sub);
    if (!user || !user.isActive) throw new AppError('User not found or inactive', 401);

    const tokens = issueTokenPair({ sub: user._id.toString(), email: user.email, role: user.role });
    await auditService.logAuthEvent(user._id.toString(), 'token_refresh', req.ip);

    sendSuccess(res, tokens);
  }
);

export const register = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { name, email, password, role } = req.body as {
      name: string;
      email: string;
      password: string;
      role?: UserRole;
    };

    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) throw new AppError('Email already registered', 409, 'EMAIL_EXISTS');

    // Only admins can create admin or system accounts
    const assignedRole =
      role && [UserRole.ADMIN, UserRole.SYSTEM].includes(role)
        ? req.user?.role === UserRole.ADMIN
          ? role
          : UserRole.OPERATOR
        : role ?? UserRole.OPERATOR;

    const user = new User({
      name,
      email: email.toLowerCase(),
      passwordHash: password, // Pre-save hook hashes it
      role: assignedRole,
    });
    await user.save();

    const tokens = issueTokenPair({ sub: user._id.toString(), email: user.email, role: user.role });

    await auditService.logAuthEvent(user._id.toString(), 'login', req.ip);

    sendSuccess(
      res,
      { user: { id: user._id, name: user.name, email: user.email, role: user.role }, ...tokens },
      201
    );
  }
);

export const getMe = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const user = await User.findById(req.user!.sub).lean();
    if (!user) throw new AppError('User not found', 404);
    sendSuccess(res, user);
  }
);
