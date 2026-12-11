import { Body, Controller, Delete, HttpCode, HttpStatus } from '@nestjs/common';
import type { AuditContext } from '../audit/audit-context';
import { CurrentAuditContext } from '../audit/audit-context.decorator';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RateLimit } from '../rate-limit/rate-limit.decorator';
import { eraseAccountSchema } from './account-erasure.schemas';
import type { EraseAccountInput } from './account-erasure.schemas';
import { AccountErasureService } from './account-erasure.service';

@Controller('me')
export class AccountErasureController {
  constructor(private readonly erasure: AccountErasureService) {}

  // Deletes the caller's own account (part 17B, ADR 0053), with their
  // password as proof. Refused with 409 while an order, a return or a
  // refund is still open. The ID comes from the token, never from the URL.
  @RateLimit('eraseAccount')
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  erase(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(eraseAccountSchema)) body: EraseAccountInput,
    @CurrentAuditContext() context: AuditContext,
  ): Promise<void> {
    return this.erasure.erase(user.id, body, context);
  }
}
