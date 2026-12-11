import { HttpStatus, RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import type { AuditContext } from '../audit/audit-context';
import type { AuthUser } from '../auth/auth-user';
import { STAFF_ONLY } from '../auth/staff-only.decorator';
import { RATE_LIMIT } from '../rate-limit/rate-limit.decorator';
import { StaffTicketsController } from './staff-tickets.controller';
import type { StaffTicketsService } from './staff-tickets.service';
import { TicketsController } from './tickets.controller';
import type { TicketsService } from './tickets.service';

const USER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const STAFF_ID = '5d1e8c2a-7b3f-4e9a-a1c6-2f8d0b4e7a93';
const TICKET_ID = '0b9c6a52-8e3d-4f71-a2c4-5d6e7f8a9b10';
const CUSTOMER: AuthUser = { id: USER_ID, sessionId: 's-1', role: 'CUSTOMER' };
const ADMIN: AuthUser = { id: STAFF_ID, sessionId: 's-2', role: 'ADMIN' };
const CONTEXT: AuditContext = {
  actorId: STAFF_ID,
  ip: '203.0.113.7',
  requestId: 'req-1',
};

function routeOf(controller: object, name: string) {
  const handler = (controller as Record<string, object>)[name];
  return {
    path: Reflect.getMetadata(PATH_METADATA, handler) as string,
    method: Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod,
    code: Reflect.getMetadata(HTTP_CODE_METADATA, handler) as
      number | undefined,
    limits: Reflect.getMetadata(RATE_LIMIT, handler) as string[] | undefined,
  };
}

describe('TicketsController', () => {
  it('is /me/tickets for customers, with limits on opening and writing', () => {
    const routes = TicketsController.prototype;
    expect(Reflect.getMetadata(PATH_METADATA, TicketsController)).toBe(
      'me/tickets',
    );
    expect(Reflect.getMetadata(STAFF_ONLY, TicketsController)).toBe(undefined);
    expect(routeOf(routes, 'list')).toMatchObject({
      path: '/',
      method: RequestMethod.GET,
    });
    expect(routeOf(routes, 'open')).toEqual({
      path: '/',
      method: RequestMethod.POST,
      code: HttpStatus.CREATED,
      limits: ['openTicket'],
    });
    expect(routeOf(routes, 'view')).toMatchObject({
      path: ':id',
      method: RequestMethod.GET,
    });
    expect(routeOf(routes, 'reply')).toEqual({
      path: ':id/messages',
      method: RequestMethod.POST,
      code: HttpStatus.CREATED,
      limits: ['ticketMessage'],
    });
  });

  it('always acts for the customer in the token', async () => {
    const tickets = {
      list: jest.fn().mockResolvedValue('list'),
      open: jest.fn().mockResolvedValue('opened'),
      view: jest.fn().mockResolvedValue('view'),
      reply: jest.fn().mockResolvedValue('replied'),
    };
    const controller = new TicketsController(
      tickets as unknown as TicketsService,
    );
    const input = {
      topic: 'OTHER' as const,
      subject: 'A question',
      message: 'Hello',
    };

    await expect(controller.list(CUSTOMER, { limit: 20 })).resolves.toBe(
      'list',
    );
    await expect(controller.open(CUSTOMER, input)).resolves.toBe('opened');
    await expect(controller.view(CUSTOMER, TICKET_ID)).resolves.toBe('view');
    await expect(
      controller.reply(CUSTOMER, TICKET_ID, { message: 'Hi' }),
    ).resolves.toBe('replied');

    expect(tickets.list).toHaveBeenCalledWith(USER_ID, { limit: 20 });
    expect(tickets.open).toHaveBeenCalledWith(USER_ID, input);
    expect(tickets.view).toHaveBeenCalledWith(USER_ID, TICKET_ID);
    expect(tickets.reply).toHaveBeenCalledWith(USER_ID, TICKET_ID, {
      message: 'Hi',
    });
  });
});

describe('StaffTicketsController', () => {
  it('is /staff/tickets for all staff', () => {
    const routes = StaffTicketsController.prototype;
    expect(Reflect.getMetadata(PATH_METADATA, StaffTicketsController)).toBe(
      'staff/tickets',
    );
    expect(Reflect.getMetadata(STAFF_ONLY, StaffTicketsController)).toBe(true);
    expect(routeOf(routes, 'reply')).toMatchObject({
      path: ':id/messages',
      method: RequestMethod.POST,
      code: HttpStatus.CREATED,
    });
    expect(routeOf(routes, 'resolve')).toMatchObject({
      path: ':id/resolve',
      method: RequestMethod.POST,
      code: HttpStatus.OK,
    });
  });

  it('names the staff member in the token as who replied or resolved', async () => {
    const tickets = {
      list: jest.fn().mockResolvedValue('list'),
      view: jest.fn().mockResolvedValue('view'),
      reply: jest.fn().mockResolvedValue('replied'),
      resolve: jest.fn().mockResolvedValue('resolved'),
    };
    const controller = new StaffTicketsController(
      tickets as unknown as StaffTicketsService,
    );

    await controller.list({ limit: 50, status: 'OPEN' });
    await controller.view(TICKET_ID);
    await controller.reply(ADMIN, TICKET_ID, { message: 'Hi' }, CONTEXT);
    await controller.resolve(ADMIN, TICKET_ID, CONTEXT);

    expect(tickets.list).toHaveBeenCalledWith({ limit: 50, status: 'OPEN' });
    expect(tickets.view).toHaveBeenCalledWith(TICKET_ID);
    expect(tickets.reply).toHaveBeenCalledWith(
      TICKET_ID,
      STAFF_ID,
      { message: 'Hi' },
      CONTEXT,
    );
    expect(tickets.resolve).toHaveBeenCalledWith(TICKET_ID, STAFF_ID, CONTEXT);
  });
});
