// Every limit in one place (ADR 0009).
// points: requests (or failures) allowed per window.
// duration: the window, in seconds.
// blockDuration: once exceeded, refuse for this many seconds (instead of
// only until the window ends).
interface RateLimit {
  points: number;
  duration: number;
  blockDuration?: number;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;

// Per-IP limits are generous: on mobile networks many customers share one IP.
export const RATE_LIMITS = {
  baseline: { points: 600, duration: MINUTE },
  register: { points: 20, duration: HOUR },
  verifyEmail: { points: 60, duration: HOUR },
  resendByIp: { points: 20, duration: HOUR },
  forgotPassword: { points: 20, duration: HOUR },
  resetPassword: { points: 20, duration: HOUR },
  // Emails we send to one address on request (verification links, "account
  // exists" notices, reset links), so nobody can flood someone else's inbox.
  emailsToAddress: { points: 5, duration: HOUR },
  login: { points: 60, duration: MINUTE },
  refresh: { points: 120, duration: MINUTE },
  logout: { points: 120, duration: MINUTE },
  // Staff are few, so their login gets a much tighter per-IP limit.
  staffLogin: { points: 10, duration: MINUTE },
  // Changing the password while signed in: the current one is checked
  // (argon2), and every wrong one also counts against the failed-login limits.
  changePassword: { points: 10, duration: HOUR },
  // Deleting one's own account checks the password the same way.
  eraseAccount: { points: 10, duration: HOUR },
  // Each invitation creates an account and sends an email.
  staffInvites: { points: 20, duration: HOUR },
  acceptInvite: { points: 20, duration: HOUR },
  // Each upload is an image to check and re-encode, the heaviest work the
  // API does (ADR 0023).
  imageUploads: { points: 120, duration: HOUR },
  // Each order holds stock for 15 minutes, so nobody may hold a shop's
  // stock with a flood of orders (ADR 0026).
  placeOrder: { points: 30, duration: HOUR },
  // Starting a payment may ask Razorpay to make an order (ADR 0027).
  startPayment: { points: 60, duration: HOUR },
  // Confirming a payment asks Razorpay about it (ADR 0027).
  confirmPayment: { points: 60, duration: HOUR },
  // Each photo for a return is checked and re-encoded, as staff's images
  // are (part 16A, ADR 0050).
  returnPhotos: { points: 60, duration: HOUR },
  // Each return keeps up to 3 photos (part 16A).
  askReturn: { points: 30, duration: HOUR },
  // Support requests (part 18A, ADR 0054): at most 5 open at once anyway.
  openTicket: { points: 10, duration: HOUR },
  ticketMessage: { points: 60, duration: HOUR },
  // Each search weighs every live product (ADR 0030). Apps search as the
  // customer types, after a pause.
  search: { points: 120, duration: MINUTE },
  // Failed logins only. A successful login clears the first one.
  loginFailuresByEmailAndIp: {
    points: 5,
    duration: HOUR,
    blockDuration: 15 * MINUTE,
  },
  loginFailuresByEmail: { points: 50, duration: HOUR, blockDuration: HOUR },
  loginFailuresByIp: { points: 200, duration: HOUR, blockDuration: HOUR },
} satisfies Record<string, RateLimit>;

export type RateLimitName = keyof typeof RATE_LIMITS;
