/** Live mode starts with an empty account id until /api/aws/accounts returns. */
export function isAccountScopePending(accountId: string): boolean {
  return accountId.trim().length === 0;
}
