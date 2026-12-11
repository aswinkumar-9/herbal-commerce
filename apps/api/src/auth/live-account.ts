// An account's name, email and password are empty once the customer erases
// it (ADR 0053), and only then: a check in the database says so. Code that
// reads a live account, such as a staff member's or one found by its email,
// says so with live(): the same details, typed as never empty. It throws if
// the account was erased after all, so an erased one is never written to or
// shown as someone.

type Detail = 'email' | 'fullName' | 'passwordHash';
const DETAILS: readonly Detail[] = ['email', 'fullName', 'passwordHash'];

type Details = Partial<Record<Detail, string | null>>;

export type Live<T> = {
  [K in keyof T]: K extends Detail ? NonNullable<T[K]> : T[K];
};

export function live<T extends Details>(account: T): Live<T>;
export function live<T extends Details>(account: T | null): Live<T> | null;
export function live<T extends Details>(account: T | null): Live<T> | null {
  if (account && DETAILS.some((detail) => account[detail] === null)) {
    throw new Error('An erased account was read as a live one');
  }
  return account as Live<T> | null;
}
