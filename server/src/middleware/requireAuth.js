import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { SESSION_COOKIE, verifySession } from '../services/session.js';
import { AppError } from './errorHandler.js';

const unauthenticated = () => new AppError('Authentication required', { status: 401, code: 'UNAUTHENTICATED' });

/**
 * Verifies the session cookie and loads the user into req.user. Every handler
 * behind this middleware must scope its data access by req.user._id.
 */
export async function requireAuth(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) throw unauthenticated();

  let userId;
  try {
    userId = verifySession(token);
  } catch {
    throw unauthenticated();
  }
  if (!mongoose.isValidObjectId(userId)) throw unauthenticated();

  const user = await User.findById(userId);
  if (!user) throw unauthenticated();

  req.user = user;
  next();
}
