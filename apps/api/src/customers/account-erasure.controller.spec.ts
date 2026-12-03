import { HttpStatus, RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import type { AuditContext } from '../audit/audit-context';
import { STAFF_ONLY } from '../auth/staff-only.decorator';
import { AccountErasureController } from './account-erasure.controller';
import type { AccountErasureService } from './account-erasure.service';

const USER_ID = '3c8e1f20-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const CONTEXT: AuditContext = {
  actorId: USER_ID,
  ip: '203.0.113.7',
  requestId: 'req-1',
};

describe('AccountErasureController', () => {
  it('is DELETE /me for the signed-in customer, answering 204', () => {
    const { erase } = AccountErasureController.prototype as unknown as Record<
      string,
      object
    >;
    expect(Reflect.getMetadata(PATH_METADATA, AccountErasureController)).toBe(
      'me',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, erase)).toBe(
      RequestMethod.DELETE,
    );
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, erase)).toBe(
      HttpStatus.NO_CONTENT,
    );
    expect(Reflect.getMetadata(STAFF_ONLY, AccountErasureController)).toBe(
      undefined,
    );
  });

  it('erases the account in the token, never one named in the request', async () => {
    const erasure = { erase: jest.fn().mockResolvedValue(undefined) };
    const controller = new AccountErasureController(
      erasure as unknown as AccountErasureService,
    );
    const body = { password: 'the-current-password-1' };

    await expect(
      controller.erase(
        { id: USER_ID, sessionId: 's-1', role: 'CUSTOMER' },
        body,
        CONTEXT,
      ),
    ).resolves.toBe(undefined);

    expect(erasure.erase).toHaveBeenCalledWith(USER_ID, body, CONTEXT);
  });
});
