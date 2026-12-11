import { HttpStatus, RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import type { AuthUser } from '../auth/auth-user';
import { STAFF_ONLY } from '../auth/staff-only.decorator';
import { MyNotificationsController } from './my-notifications.controller';
import {
  myNotificationsQuerySchema,
  notificationsSeenSchema,
} from './my-notifications.schemas';
import type { MyNotificationsService } from './my-notifications.service';

const USER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const CUSTOMER: AuthUser = { id: USER_ID, sessionId: 's-1', role: 'CUSTOMER' };

function routeOf(name: keyof MyNotificationsController) {
  const handler = MyNotificationsController.prototype[name];
  return {
    path: Reflect.getMetadata(PATH_METADATA, handler) as string,
    method: Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod,
    code: Reflect.getMetadata(HTTP_CODE_METADATA, handler) as
      number | undefined,
  };
}

describe('MyNotificationsController', () => {
  it('is /me/notifications for customers: the list, how many are new, and marking them seen', () => {
    expect(Reflect.getMetadata(PATH_METADATA, MyNotificationsController)).toBe(
      'me/notifications',
    );
    expect(Reflect.getMetadata(STAFF_ONLY, MyNotificationsController)).toBe(
      undefined,
    );
    expect(routeOf('list')).toMatchObject({
      path: '/',
      method: RequestMethod.GET,
    });
    expect(routeOf('unread')).toMatchObject({
      path: 'unread',
      method: RequestMethod.GET,
    });
    expect(routeOf('markSeen')).toEqual({
      path: 'seen',
      method: RequestMethod.POST,
      code: HttpStatus.OK,
    });
  });

  it('always reads and marks the token’s customer’s own', async () => {
    const notifications = {
      list: jest.fn().mockResolvedValue({}),
      unread: jest.fn().mockResolvedValue({ unread: 0 }),
      markSeen: jest.fn().mockResolvedValue({ unread: 0 }),
    };
    const controller = new MyNotificationsController(
      notifications as unknown as MyNotificationsService,
    );

    await controller.list(CUSTOMER, { limit: 20 });
    await controller.unread(CUSTOMER);
    await controller.markSeen(CUSTOMER, undefined);

    expect(notifications.list).toHaveBeenCalledWith(USER_ID, { limit: 20 });
    expect(notifications.unread).toHaveBeenCalledWith(USER_ID);
    expect(notifications.markSeen).toHaveBeenCalledWith(USER_ID, undefined);
  });
});

describe('the notification schemas', () => {
  it('lists 20 at a time, at most 50', () => {
    expect(myNotificationsQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(myNotificationsQuerySchema.parse({ limit: '50' })).toEqual({
      limit: 50,
    });
    expect(myNotificationsQuerySchema.safeParse({ limit: '0' }).success).toBe(
      false,
    );
    expect(myNotificationsQuerySchema.safeParse({ limit: '51' }).success).toBe(
      false,
    );
  });

  it('marks seen up to an ISO time, or now without one', () => {
    expect(
      notificationsSeenSchema.parse({ upTo: '2026-12-11T09:15:00.000Z' }),
    ).toEqual({ upTo: '2026-12-11T09:15:00.000Z' });
    expect(notificationsSeenSchema.parse({})).toEqual({});
    expect(notificationsSeenSchema.parse(undefined)).toBeUndefined();
    const notATime = notificationsSeenSchema.safeParse({ upTo: 'yesterday' });
    expect(notATime.error?.issues[0]?.message).toBe(
      'Give the time of the newest notification shown',
    );
  });
});
