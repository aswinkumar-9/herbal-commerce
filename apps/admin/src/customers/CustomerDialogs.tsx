import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { fieldProblems, problemMessage } from '../api/problems';
import { Button } from '../components/Button';
import { Dialog, DialogActions } from '../components/Dialog';
import { TextAreaField } from '../components/Field';
import { useToasts } from '../components/toast-context';
import { Problem } from '../orders/OrderDialogs';
import { setCustomerStatus } from './customers-api';
import type { Customer } from './customers-api';
import {
  STATUS_REASON_MAX,
  STATUS_REASON_RULE,
  statusReason,
} from './customer-display';
import { customerChanged } from './customers-queries';

// Disables an active account, or enables a disabled one, for a Super User
// (part 17A, ADR 0052). The reason goes into the audit log and shows on
// the customer's page; the customer is never told it.
export function AccountStatusDialog({
  open,
  customer,
  onClose,
}: {
  open: boolean;
  customer: Customer;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const disabling = customer.status === 'ACTIVE';
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const save = useMutation({
    mutationFn: (tidy: string) =>
      setCustomerStatus(customer.id, disabling ? 'DISABLED' : 'ACTIVE', tidy),
    onSuccess: (saved) => {
      customerChanged(queryClient, saved);
      toasts.show(
        `${saved.fullName}’s account ${saved.status === 'DISABLED' ? 'disabled' : 'enabled'}`,
      );
      close();
    },
    onError: (failed) => {
      const said = fieldProblems(failed).reason;
      setError(said);
      setProblem(said ? null : problemMessage(failed));
      if (said) {
        box.current?.focus();
      }
    },
  });

  function close() {
    setReason('');
    setProblem(null);
    setError(undefined);
    onClose();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) {
      return;
    }
    const tidy = statusReason(reason);
    setProblem(null);
    if (!tidy) {
      setError(STATUS_REASON_RULE);
      box.current?.focus();
      return;
    }
    setError(undefined);
    save.mutate(tidy);
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      locked={save.isPending}
      tone={disabling ? 'danger' : 'default'}
      size="md"
      title={
        disabling
          ? `Disable ${customer.fullName}’s account?`
          : `Enable ${customer.fullName}’s account?`
      }
      description={
        disabling ? (
          <p>
            They are signed out everywhere at once, and can’t sign in until a
            Super User enables the account again. Their orders go on: paid ones
            are still packed and shipped.
          </p>
        ) : (
          <p>They can sign in again with their password.</p>
        )
      }
    >
      <form noValidate onSubmit={submit} className="mt-5 space-y-5">
        {problem ? <Problem>{problem}</Problem> : null}
        <TextAreaField
          ref={box}
          label="Why"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setError(undefined);
            setProblem(null);
          }}
          maxLength={STATUS_REASON_MAX}
          hint="For staff: it shows on this page and in the audit log. The customer isn’t told."
          error={error}
        />
        <DialogActions>
          <Button onClick={close} disabled={save.isPending}>
            Keep it
          </Button>
          <Button
            type="submit"
            variant={disabling ? 'danger' : 'primary'}
            busy={save.isPending}
            busyLabel={disabling ? 'Disabling…' : 'Enabling…'}
          >
            {disabling ? 'Disable the account' : 'Enable the account'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
