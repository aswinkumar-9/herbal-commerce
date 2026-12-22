import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { RetryLaterException } from '../common/retry-later.exception';
import type { Env } from '../config/env';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../rate-limit/rate-limit.service';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { hashToken } from './token.util';

type CreateUserArgs = {
  data: {
    role: string;
    passwordHash: string;
    emailVerificationTokens: { create: { tokenHash: string } };
  };
};

const tooManyRequests = () =>
  new RetryLaterException(429, 'Too many requests.', 'RATE_LIMITED', 3600);

function setup() {
  const tx = {
    emailVerificationToken: { updateMany: jest.fn() },
    user: { updateMany: jest.fn() },
  };
  const prisma = {
    user: { findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    emailVerificationToken: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      deleteMany: jest.fn(),
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (t: typeof tx) => unknown)(tx)
      : Promise.all(arg as unknown[]),
  );
  const passwords = {
    hash: jest.fn().mockResolvedValue('$argon2id$fake-hash'),
  };
  const mail = {
    sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
    sendAccountExistsNotice: jest.fn().mockResolvedValue(undefined),
  };
  const config = { get: jest.fn().mockReturnValue('http://localhost:3001') };
  const limits = { consume: jest.fn().mockResolvedValue(undefined) };
  const logger = { warn: jest.fn() };
  const service = new AuthService(
    prisma as unknown as PrismaService,
    passwords as unknown as PasswordService,
    mail as unknown as MailService,
    config as unknown as ConfigService<Env, true>,
    limits as unknown as RateLimitService,
    logger as unknown as PinoLogger,
  );
  return { service, prisma, tx, passwords, mail, limits };
}

const input = {
  email: 'aswin@example.com',
  password: 'a-long-password-1',
  fullName: 'Aswin',
};

describe('AuthService.register', () => {
  it('creates a CUSTOMER with hashed password and token, and emails the raw token', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'user-1' });

    await service.register(input);

    const { data } = prisma.user.create.mock.calls[0][0] as CreateUserArgs;
    expect(data.role).toBe('CUSTOMER');
    expect(data.passwordHash).toBe('$argon2id$fake-hash');
    expect(JSON.stringify(data)).not.toContain(input.password);

    const storedHash = data.emailVerificationTokens.create.tokenHash;
    const url = mail.sendVerificationEmail.mock.calls[0][2] as string;
    const rawToken = new URL(url).searchParams.get('token') as string;
    expect(rawToken).not.toBe(storedHash);
    expect(hashToken(rawToken)).toBe(storedHash);
  });

  it('gives the same answer for an existing email, creates nothing and still hashes', async () => {
    const { service, prisma, passwords, mail } = setup();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'user-1' });
    const forNewEmail = await service.register(input);

    prisma.user.create.mockClear();
    passwords.hash.mockClear();
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
    const forExistingEmail = await service.register(input);

    expect(forExistingEmail).toEqual(forNewEmail);
    expect(passwords.hash).toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(mail.sendAccountExistsNotice).toHaveBeenCalledWith(
      'aswin@example.com',
    );
  });

  it('treats a simultaneous duplicate registration as an existing account', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );

    await expect(service.register(input)).resolves.toBeDefined();
    expect(mail.sendAccountExistsNotice).toHaveBeenCalled();
  });

  it('counts against the emails-to-this-address limit and refuses before hashing', async () => {
    const { service, prisma, passwords, mail, limits } = setup();
    limits.consume.mockRejectedValueOnce(tooManyRequests());

    await expect(service.register(input)).rejects.toBeInstanceOf(
      RetryLaterException,
    );
    expect(limits.consume).toHaveBeenCalledWith('emailsToAddress', input.email);
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
    expect(mail.sendAccountExistsNotice).not.toHaveBeenCalled();
  });
});

describe('AuthService.verifyEmail', () => {
  it('rejects an unknown token', async () => {
    const { service, prisma } = setup();
    prisma.emailVerificationToken.findUnique.mockResolvedValue(null);
    await expect(service.verifyEmail('x'.repeat(43))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects an expired or already used token and verifies nobody', async () => {
    const { service, prisma, tx } = setup();
    prisma.emailVerificationToken.findUnique.mockResolvedValue({
      userId: 'u1',
    });
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.verifyEmail('x'.repeat(43))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it('looks the token up by its hash and marks the user verified', async () => {
    const { service, prisma, tx } = setup();
    const raw = 'raw-token-value-'.repeat(3);
    prisma.emailVerificationToken.findUnique.mockResolvedValue({
      userId: 'u1',
    });
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 1 });
    tx.user.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.verifyEmail(raw)).resolves.toEqual({
      message: 'Email address verified.',
    });
    expect(prisma.emailVerificationToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashToken(raw) },
      select: { userId: true },
    });
    expect(tx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1', emailVerifiedAt: null } }),
    );
  });
});

describe('AuthService.resendVerification', () => {
  it('answers the same for an unknown email and sends nothing', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      service.resendVerification('nobody@example.com'),
    ).resolves.toBeDefined();
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('sends nothing for an already verified account', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      fullName: 'Aswin',
      emailVerifiedAt: new Date(),
    });
    await service.resendVerification('aswin@example.com');
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('sends nothing during the one-minute cooldown', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      fullName: 'Aswin',
      emailVerifiedAt: null,
    });
    prisma.emailVerificationToken.findFirst.mockResolvedValue({ id: 't1' });
    await service.resendVerification('aswin@example.com');
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('replaces unused tokens and emails a new link for an unverified account', async () => {
    const { service, prisma, mail } = setup();
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      fullName: 'Aswin',
      emailVerifiedAt: null,
    });
    prisma.emailVerificationToken.findFirst.mockResolvedValue(null);

    await service.resendVerification('aswin@example.com');

    expect(prisma.emailVerificationToken.deleteMany).toHaveBeenCalled();
    expect(prisma.emailVerificationToken.create).toHaveBeenCalled();
    expect(mail.sendVerificationEmail).toHaveBeenCalledWith(
      'aswin@example.com',
      'Aswin',
      expect.stringContaining('/verify-email?token='),
    );
  });

  it('counts every request against the address limit, unknown emails too', async () => {
    const { service, prisma, limits } = setup();
    prisma.user.findUnique.mockResolvedValue(null);

    await service.resendVerification('nobody@example.com');
    expect(limits.consume).toHaveBeenCalledWith(
      'emailsToAddress',
      'nobody@example.com',
    );
  });

  it('refuses with 429 before any lookup once the address had too many emails', async () => {
    const { service, prisma, mail, limits } = setup();
    limits.consume.mockRejectedValueOnce(tooManyRequests());

    await expect(
      service.resendVerification('aswin@example.com'),
    ).rejects.toBeInstanceOf(RetryLaterException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });
});

describe('AuthService.getProfile', () => {
  it('reads only the fields a customer may see about themselves', async () => {
    const { service, prisma } = setup();
    const profile = {
      id: 'u1',
      email: 'aswin@example.com',
      fullName: 'Aswin',
      role: 'CUSTOMER',
      emailVerifiedAt: null,
      createdAt: new Date(),
    };
    prisma.user.findUnique.mockResolvedValue(profile);

    await expect(service.getProfile('u1')).resolves.toEqual(profile);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'u1' },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    });
  });
});

// New in Part 3C-1.
describe('AuthService.updateProfile', () => {
  it('changes only the name of the signed-in user, then answers with the profile', async () => {
    const { service, prisma } = setup();
    const profile = {
      id: 'u1',
      email: 'aswin@example.com',
      fullName: 'Asha K',
    };
    prisma.user.updateMany.mockResolvedValue({ count: 1 });
    prisma.user.findUnique.mockResolvedValue(profile);

    await expect(
      service.updateProfile('u1', { fullName: 'Asha K' }),
    ).resolves.toEqual(profile);

    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { fullName: 'Asha K' },
    });
    // The answer is read after the change, with the profile's own fields.
    const [updated] = prisma.user.updateMany.mock.invocationCallOrder;
    const [read] = prisma.user.findUnique.mock.invocationCallOrder;
    expect(updated).toBeLessThan(read);
    expect(prisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1' } }),
    );
  });

  it('answers null if the account no longer exists', async () => {
    const { service, prisma } = setup();
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.updateProfile('u1', { fullName: 'Asha K' }),
    ).resolves.toBeNull();
  });
});
