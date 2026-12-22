import { MailService } from './mail.service';
import { MailMessage } from './mail.types';

describe('MailService', () => {
  const send = jest.fn<Promise<void>, [MailMessage]>();
  const service = new MailService({ send });

  beforeEach(() => send.mockReset().mockResolvedValue(undefined));

  it('sends an email written elsewhere as it is, and passes on a failure', async () => {
    const message = {
      to: 'a@example.com',
      subject: 'Your order 7KQ2M9XDPA is packed',
      text: 'Hello',
      html: '<p>Hello</p>',
    };
    await service.send(message);
    expect(send).toHaveBeenCalledWith(message);

    const failure = new Error('the mail server is down');
    send.mockRejectedValueOnce(failure);
    await expect(service.send(message)).rejects.toBe(failure);
  });

  it('sends a verification email containing the link', async () => {
    await service.sendVerificationEmail(
      'a@example.com',
      'Aswin',
      'http://localhost:3001/verify?token=abc',
    );
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('a@example.com');
    expect(message.text).toContain('http://localhost:3001/verify?token=abc');
    expect(message.html).toContain('http://localhost:3001/verify?token=abc');
  });

  it('escapes the name in the HTML body', async () => {
    await service.sendVerificationEmail(
      'a@example.com',
      '<script>alert(1)</script>',
      'http://localhost:3001/verify?token=abc',
    );
    const message = send.mock.calls[0][0];
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('&lt;script&gt;');
  });

  it('sends the account-exists notice without any link', async () => {
    await service.sendAccountExistsNotice('a@example.com');
    const message = send.mock.calls[0][0];
    expect(message.text).not.toContain('http');
    expect(message.html).not.toContain('href');
  });

  it('sends the reset link and says it is valid for 30 minutes', async () => {
    await service.sendPasswordResetEmail(
      'a@example.com',
      'Aswin',
      'http://localhost:3001/reset-password?token=abc',
    );
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('a@example.com');
    expect(message.subject).toBe('Reset your password');
    expect(message.text).toContain(
      'http://localhost:3001/reset-password?token=abc',
    );
    expect(message.html).toContain(
      'href="http://localhost:3001/reset-password?token=abc"',
    );
    expect(message.text).toContain('30 minutes');
  });

  it('escapes the name in the reset email', async () => {
    await service.sendPasswordResetEmail(
      'a@example.com',
      '<img src=x onerror=alert(1)>',
      'http://localhost:3001/reset-password?token=abc',
    );
    const message = send.mock.calls[0][0];
    expect(message.html).not.toContain('<img');
    expect(message.html).toContain('&lt;img');
  });

  it('sends the password-changed notice without any link', async () => {
    await service.sendPasswordChangedNotice('a@example.com', 'Aswin');
    const message = send.mock.calls[0][0];
    expect(message.subject).toBe('Your password was changed');
    expect(message.text).toContain('signed out on all devices');
    expect(message.text).not.toContain('http');
    expect(message.html).not.toContain('href');
  });

  it('sends the account-erased notice to the address it had, saying what is kept, without any link (ADR 0053)', async () => {
    await service.sendAccountErasedNotice('asha@example.com', 'Asha <Rao>');
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('asha@example.com');
    expect(message.subject).toBe('Your account was deleted');
    expect(message.text).toContain('Hello Asha <Rao>,');
    expect(message.text).toContain(
      'saved addresses, cart and support requests are erased',
    );
    expect(message.text).toContain('keep the records of your orders');
    expect(message.text).toContain('sign up again with this email address');
    expect(message.html).toContain('Hello Asha &lt;Rao&gt;,');
    expect(message.text).not.toContain('http');
    expect(message.html).not.toContain('href');
  });

  it('says staff replied to a support request, with its link but not the reply (ADR 0054)', async () => {
    await service.sendTicketReply(
      'asha@example.com',
      'Asha <Rao>',
      'S-7KQ2M9XD',
      'https://shop.example.com/support/0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10',
    );
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('asha@example.com');
    expect(message.subject).toBe('We replied to your request S-7KQ2M9XD');
    expect(message.text).toContain('Hello Asha <Rao>,\n\n');
    expect(message.text).toContain(
      'https://shop.example.com/support/0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10',
    );
    expect(message.html).toContain('Hello Asha &lt;Rao&gt;,');
    expect(message.html).toContain(
      'href="https://shop.example.com/support/0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10"',
    );
  });

  it('sends the Admin invitation with its link, valid for 72 hours', async () => {
    await service.sendAdminInvitation(
      'dev.admin1@example.com',
      'Dev Admin',
      'http://localhost:5173/accept-invite?token=abc',
    );
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('dev.admin1@example.com');
    expect(message.subject).toBe(
      'You are invited to Herbal Commerce as an Admin',
    );
    expect(message.text).toContain(
      'http://localhost:5173/accept-invite?token=abc',
    );
    expect(message.html).toContain(
      'href="http://localhost:5173/accept-invite?token=abc"',
    );
    expect(message.text).toContain('72 hours');
    // The Admin sets up the app themselves now (ADR 0038).
    expect(message.text).toContain('authenticator app');
    expect(message.text).not.toContain('developer');
  });

  it('escapes the name in the invitation', async () => {
    await service.sendAdminInvitation(
      'dev.admin1@example.com',
      '<b onmouseover=alert(1)>',
      'http://localhost:5173/accept-invite?token=abc',
    );
    const message = send.mock.calls[0][0];
    expect(message.html).not.toContain('<b ');
    expect(message.html).toContain('&lt;b onmouseover');
  });

  it('sends the link to set up the authenticator app again, with the name escaped (ADR 0038)', async () => {
    await service.sendAuthenticatorReset(
      'dev.admin1@example.com',
      '<b onmouseover=alert(1)>',
      'http://localhost:5173/reset-authenticator?token=abc',
    );
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('dev.admin1@example.com');
    expect(message.subject).toBe(
      'Set up your authenticator app again for Herbal Commerce',
    );
    expect(message.text).toContain(
      'http://localhost:5173/reset-authenticator?token=abc',
    );
    expect(message.html).toContain(
      'href="http://localhost:5173/reset-authenticator?token=abc"',
    );
    expect(message.text).toContain('72 hours');
    expect(message.text).toContain('tell a Super User');
    expect(message.html).not.toContain('<b ');
    expect(message.html).toContain('&lt;b onmouseover');
  });
});
