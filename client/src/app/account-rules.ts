// The server's limits for staff accounts (server/src/models/User.js).
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const passwordError = (password: string) =>
  password.length < 8 || password.length > 72 ? 'Use 8 to 72 characters.' : '';
