import { Inject, Injectable } from '@nestjs/common';
import { MAIL_TRANSPORT } from './mail.types';
import type { MailMessage, MailTransport } from './mail.types';

// Also for the order emails (ADR 0029).
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

@Injectable()
export class MailService {
  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
  ) {}

  // Sends an email written elsewhere: the order emails (ADR 0029), whose
  // words are in notifications/order-emails.ts.
  async send(message: MailMessage): Promise<void> {
    await this.transport.send(message);
  }

  async sendVerificationEmail(
    to: string,
    fullName: string,
    verificationUrl: string,
  ): Promise<void> {
    await this.transport.send({
      to,
      subject: 'Verify your email address',
      text:
        `Hello ${fullName},\n\n` +
        `Please verify your email address using this link (valid for 24 hours):\n` +
        `${verificationUrl}\n\n` +
        `If you did not create an account, you can ignore this email.`,
      html:
        `<p>Hello ${escapeHtml(fullName)},</p>` +
        `<p>Please verify your email address (the link is valid for 24 hours):</p>` +
        `<p><a href="${escapeHtml(verificationUrl)}">${escapeHtml(verificationUrl)}</a></p>` +
        `<p>If you did not create an account, you can ignore this email.</p>`,
    });
  }

  // Sent when someone tries to register an email that already has an account.
  async sendAccountExistsNotice(to: string): Promise<void> {
    await this.transport.send({
      to,
      subject: 'Sign-up attempt for your email address',
      text:
        'Someone tried to create an account with this email address, but an account already exists. ' +
        'If this was you, please sign in instead. If not, you can ignore this email.',
      html:
        '<p>Someone tried to create an account with this email address, but an account already exists.</p>' +
        '<p>If this was you, please sign in instead. If not, you can ignore this email.</p>',
    });
  }

  async sendPasswordResetEmail(
    to: string,
    fullName: string,
    resetUrl: string,
  ): Promise<void> {
    await this.transport.send({
      to,
      subject: 'Reset your password',
      text:
        `Hello ${fullName},\n\n` +
        `Use this link to choose a new password (valid for 30 minutes, and only once):\n` +
        `${resetUrl}\n\n` +
        `If you did not ask for this, you can ignore this email. Your password stays the same.`,
      html:
        `<p>Hello ${escapeHtml(fullName)},</p>` +
        `<p>Use this link to choose a new password (valid for 30 minutes, and only once):</p>` +
        `<p><a href="${escapeHtml(resetUrl)}">${escapeHtml(resetUrl)}</a></p>` +
        `<p>If you did not ask for this, you can ignore this email. Your password stays the same.</p>`,
    });
  }

  // Sent after every password reset. No link on purpose: a security notice
  // with a link teaches people to click links in emails.
  async sendPasswordChangedNotice(to: string, fullName: string): Promise<void> {
    await this.transport.send({
      to,
      subject: 'Your password was changed',
      text:
        `Hello ${fullName},\n\n` +
        `The password of your account was just changed, and you were signed out on all devices.\n\n` +
        `If this was you, there is nothing else to do. If it was not, open the app or website ` +
        `yourself, choose "Forgot password" to set a new one, and contact our support.`,
      html:
        `<p>Hello ${escapeHtml(fullName)},</p>` +
        `<p>The password of your account was just changed, and you were signed out on all devices.</p>` +
        `<p>If this was you, there is nothing else to do. If it was not, open the app or website ` +
        `yourself, choose "Forgot password" to set a new one, and contact our support.</p>`,
    });
  }

  // Staff replied to a support request (part 18A, ADR 0054). The reply
  // itself is read on the website, after signing in.
  async sendTicketReply(
    to: string,
    fullName: string,
    reference: string,
    ticketUrl: string,
  ): Promise<void> {
    await this.transport.send({
      to,
      subject: `We replied to your request ${reference}`,
      text:
        `Hello ${fullName},\n\n` +
        `We replied to your support request ${reference}. Read the reply, and answer it if you need to, here:\n` +
        `${ticketUrl}`,
      html:
        `<p>Hello ${escapeHtml(fullName)},</p>` +
        `<p>We replied to your support request ${escapeHtml(reference)}. Read the reply, and answer it if you need to:</p>` +
        `<p><a href="${escapeHtml(ticketUrl)}">${escapeHtml(ticketUrl)}</a></p>`,
    });
  }

  // The last email to a customer who deleted their account (ADR 0053), sent
  // once nothing of them is kept. No link: there is no account to open.
  async sendAccountErasedNotice(to: string, fullName: string): Promise<void> {
    await this.transport.send({
      to,
      subject: 'Your account was deleted',
      text:
        `Hello ${fullName},\n\n` +
        `Your account was deleted, as you asked. Your name, email address, password, saved addresses, ` +
        `cart and support requests are erased, and you were signed out on all devices.\n\n` +
        `The law asks us to keep the records of your orders, their payments and returns, with the name, ` +
        `address and phone they were delivered to. They are no longer tied to any account.\n\n` +
        `You are welcome to sign up again with this email address at any time. If you did not ask ` +
        `for this, contact our support.`,
      html:
        `<p>Hello ${escapeHtml(fullName)},</p>` +
        `<p>Your account was deleted, as you asked. Your name, email address, password, saved addresses, ` +
        `cart and support requests are erased, and you were signed out on all devices.</p>` +
        `<p>The law asks us to keep the records of your orders, their payments and returns, with the name, ` +
        `address and phone they were delivered to. They are no longer tied to any account.</p>` +
        `<p>You are welcome to sign up again with this email address at any time. If you did not ask ` +
        `for this, contact our support.</p>`,
    });
  }

  // An invitation for a new Admin (ADR 0015). The link lets them choose their
  // own password, so nobody else ever knows it.
  async sendAdminInvitation(
    to: string,
    fullName: string,
    invitationUrl: string,
  ): Promise<void> {
    await this.transport.send({
      to,
      subject: 'You are invited to Herbal Commerce as an Admin',
      text:
        `Hello ${fullName},\n\n` +
        `You have been invited to Herbal Commerce as an Admin. Use this link to choose your password and set up an authenticator app (valid for 72 hours, and only once):\n` +
        `${invitationUrl}\n\n` +
        `Your password needs at least 16 characters. Have an authenticator app ready on your phone, ` +
        `such as Google Authenticator or Microsoft Authenticator.\n\n` +
        `If you did not expect this invitation, you can ignore this email.`,
      html:
        `<p>Hello ${escapeHtml(fullName)},</p>` +
        `<p>You have been invited to Herbal Commerce as an Admin. Use this link to choose your password and set up an authenticator app (valid for 72 hours, and only once):</p>` +
        `<p><a href="${escapeHtml(invitationUrl)}">${escapeHtml(invitationUrl)}</a></p>` +
        `<p>Your password needs at least 16 characters. Have an authenticator app ready on your phone, ` +
        `such as Google Authenticator or Microsoft Authenticator.</p>` +
        `<p>If you did not expect this invitation, you can ignore this email.</p>`,
    });
  }

  // A Super User reset the Admin's authenticator app (ADR 0038): the link
  // sets it up again, with the Admin's own password.
  async sendAuthenticatorReset(
    to: string,
    fullName: string,
    setupUrl: string,
  ): Promise<void> {
    await this.transport.send({
      to,
      subject: 'Set up your authenticator app again for Herbal Commerce',
      text:
        `Hello ${fullName},\n\n` +
        `A Super User reset the authenticator app you use to sign in to Herbal Commerce, so your old codes no longer work. ` +
        `Use this link to set it up again, with your password (valid for 72 hours, and only once):\n` +
        `${setupUrl}\n\n` +
        `If you did not ask for this, tell a Super User at once.`,
      html:
        `<p>Hello ${escapeHtml(fullName)},</p>` +
        `<p>A Super User reset the authenticator app you use to sign in to Herbal Commerce, so your old codes no longer work. ` +
        `Use this link to set it up again, with your password (valid for 72 hours, and only once):</p>` +
        `<p><a href="${escapeHtml(setupUrl)}">${escapeHtml(setupUrl)}</a></p>` +
        `<p>If you did not ask for this, tell a Super User at once.</p>`,
    });
  }
}
